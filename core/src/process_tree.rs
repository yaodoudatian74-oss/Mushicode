//! Kill everything a spawned command started, not only the command.
//!
//! Killing a child by pid leaves its own children running, reparented to
//! init. On Unix a child that leads its own process group is killed together
//! with every descendant still in the group by one `killpg`. On Windows the
//! child is put in a Job Object, which also holds every process it starts. A
//! descendant that leaves on purpose (`setsid`, a daemon's double fork)
//! escapes.

/// A child and every process it started, killed together on drop unless
/// [`release`](Self::release)d first.
pub struct ProcessTree {
    /// The child's pid, which is its group's id when it leads one. If it does
    /// not, `killpg` finds no such group and kills nothing.
    #[cfg(unix)]
    pgid: Option<u32>,
    /// `None` when the child could not be put in a job.
    #[cfg(windows)]
    job: Option<job::Job>,
    armed: bool,
}

impl ProcessTree {
    /// The tree of `child`, which on Unix must lead its own process group.
    pub fn of(child: &tokio::process::Child) -> Self {
        Self {
            #[cfg(unix)]
            pgid: child.id(),
            #[cfg(windows)]
            job: job::Job::holding(child.raw_handle()),
            armed: true,
        }
    }

    /// [`Self::of`] for a std child.
    pub fn of_std(child: &std::process::Child) -> Self {
        Self {
            #[cfg(unix)]
            pgid: Some(child.id()),
            #[cfg(windows)]
            job: job::Job::holding(Some(std::os::windows::io::AsRawHandle::as_raw_handle(
                child,
            ))),
            armed: true,
        }
    }

    /// Stop tracking without killing: what a finished command deliberately
    /// left running (`nohup server &`) stays up.
    pub fn release(mut self) {
        self.armed = false;
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        if !self.armed {
            return;
        }
        #[cfg(unix)]
        if let Some(pgid) = self.pgid.and_then(|pid| libc::pid_t::try_from(pid).ok()) {
            // SAFETY: a plain syscall. ESRCH means the group is already empty.
            unsafe { libc::killpg(pgid, libc::SIGKILL) };
        }
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
    }
}

#[cfg(windows)]
mod job {
    use std::io;
    use std::os::windows::io::RawHandle;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, TerminateJobObject,
    };

    /// An anonymous Job Object. Closing it leaves its processes running.
    pub(super) struct Job(HANDLE);

    // SAFETY: a job handle can be used and closed from any thread.
    unsafe impl Send for Job {}

    impl Job {
        /// A new job holding `process`, which joins right after spawn, before
        /// a shell runs its script. `None`, logged, if the OS refuses.
        pub(super) fn holding(process: Option<RawHandle>) -> Option<Self> {
            Self::try_holding(process?)
                .inspect_err(|e| log::warn!("cannot track the child's process tree: {e}"))
                .ok()
        }

        fn try_holding(process: RawHandle) -> io::Result<Self> {
            // SAFETY: null attributes and a null name make an anonymous job.
            let handle = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Self(handle);
            // SAFETY: the job is open until `job` drops; the process is open
            // while the caller holds its child.
            if unsafe { AssignProcessToJobObject(job.0, process as HANDLE) } == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(job)
        }

        pub(super) fn terminate(&self) {
            // SAFETY: the handle is open until drop.
            unsafe { TerminateJobObject(self.0, 1) };
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: opened in `try_holding` and closed only here.
            unsafe { CloseHandle(self.0) };
        }
    }
}

/// Process checks for the tests of what spawns a tree.
#[cfg(all(test, unix))]
pub mod testing {
    use std::time::{Duration, Instant};

    /// Running, as opposed to gone or a zombie waiting for init to reap it.
    pub fn is_running(pid: u32) -> bool {
        let out = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .unwrap();
        let stat = String::from_utf8_lossy(&out.stdout);
        !stat.trim().is_empty() && !stat.trim().starts_with('Z')
    }

    /// Whether `pid` stops within a few seconds: SIGKILL lands asynchronously.
    pub fn stops_running(pid: u32) -> bool {
        let deadline = Instant::now() + Duration::from_secs(5);
        while is_running(pid) {
            if Instant::now() > deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        true
    }
}
