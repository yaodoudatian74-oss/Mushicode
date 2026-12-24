//! The crawling bug — mushicode's identity mark.
//!
//! Every animated appearance of the bug builds on this one component:
//! [`Crawl`] holds the continuous position, and [`line`]/[`line_in`] render
//! it crawling the full-width ground. The chat shows that line above the
//! working words in its always-reserved live region (`transcript.rs`), and
//! the onboarding screen shows the same line under its header — one bug,
//! identical everywhere. (The static swarm in the banner is layout art,
//! not animation — it lives in `banner.rs`.)
//!
//! Mode is body language only: motion (still at rest, crawling while busy)
//! and coat (soft lime, brand lime, cocoon violet) — geometry never changes with
//! mode. Walls move only on resize; a bug caught beyond a wall that moved
//! in is carried along with it, so it is never painted off-screen.

use ratatui::style::{Color, Style};
use ratatui::text::{Line, Span};

use super::theme::{self, glyph};

/// The narrowest terrarium (in cells), for tiny terminals.
const ROAM_MIN: usize = 7;

/// The terrarium's right wall for a screen `width` cells wide: the bug at
/// the wall leaves the same two-cell margin on the right as on the left.
pub fn roam_bound(width: u16) -> usize {
    (width as usize).saturating_sub(7).max(ROAM_MIN)
}

/// The bug's continuous position and heading.
///
/// Advanced one cell at a time by [`Crawl::tick`], bouncing off cell 0 and
/// the caller's wall.
#[derive(Default)]
pub struct Crawl {
    pos: usize,
    heading_left: bool,
}

impl Crawl {
    /// One UI tick (the 90ms cadence) against the current wall.
    ///
    /// The bug moves a cell per tick while `crawling` and holds still
    /// otherwise, so motion on screen always means work in flight. A bug
    /// beyond the wall (the terminal shrank) is pulled back onto it.
    pub fn tick(&mut self, crawling: bool, bound: usize) {
        self.pos = self.pos.min(bound);
        if !crawling {
            return;
        }
        if self.pos >= bound {
            self.heading_left = true;
        } else if self.pos == 0 {
            self.heading_left = false;
        }
        self.pos = if self.heading_left {
            self.pos.saturating_sub(1)
        } else {
            self.pos + 1
        };
    }
}

/// The bug mid-crawl as spans: two-space margin, lead, styled bug, trail.
/// Fixed width (margin + `bound` + the bug), whatever the position.
///
/// The position is held to `bound` here as well as in [`Crawl::tick`]: a
/// resize repaints before the next tick, and that frame must not clip the
/// bug at the new right edge.
fn crawling(crawl: &Crawl, bound: usize, style: Style) -> Vec<Span<'static>> {
    let pos = crawl.pos.min(bound);
    let bug = if crawl.heading_left {
        glyph::BUG_LONE
    } else {
        glyph::BUG
    };
    vec![
        Span::raw(format!("  {}", " ".repeat(pos))),
        Span::styled(bug.to_string(), style),
        Span::raw(" ".repeat(bound - pos)),
    ]
}

/// The terrarium line in the bug's default coat, soft brand lime.
pub fn line(crawl: &Crawl, width: u16) -> Line<'static> {
    line_in(crawl, width, theme::brand_soft())
}

/// The terrarium line in a caller-chosen coat: the lone bug on a line of
/// its own, roaming the screen-wide lane. Words never render here — mode is
/// expressed only through the coat and whether it moves.
pub fn line_in(crawl: &Crawl, width: u16, color: Color) -> Line<'static> {
    Line::from(crawling(
        crawl,
        roam_bound(width),
        Style::default().fg(color),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Drive `n` ticks and collect each position.
    fn path(crawl: &mut Crawl, n: usize, busy: bool, bound: usize) -> Vec<usize> {
        (0..n)
            .map(|_| {
                crawl.tick(busy, bound);
                crawl.pos
            })
            .collect()
    }

    /// The lane spans the screen, less a two-cell margin on each side.
    #[test]
    fn the_lane_spans_the_screen_inside_its_margins() {
        let mut crawl = Crawl::default();
        path(&mut crawl, roam_bound(120), true, roam_bound(120));
        assert_eq!(crawl.pos, roam_bound(120), "reaches the far wall");
        let row = flat(&line(&crawl, 120).spans);
        assert_eq!(
            row.trim_end().len(),
            118,
            "two cells clear of the right edge"
        );
        assert_eq!(roam_bound(10), ROAM_MIN, "tiny terminals keep a lane");
    }

    /// The bug bounces between the walls and faces the way it crawls.
    #[test]
    fn the_bug_bounces_inside_the_walls() {
        let mut crawl = Crawl::default();
        let seen = path(&mut crawl, 28, true, 7);
        assert_eq!(*seen.iter().max().unwrap(), 7, "reaches the wall");
        assert_eq!(*seen.iter().min().unwrap(), 0, "returns to the margin");
        // Facing flips with direction.
        let mut crawl = Crawl::default();
        crawl.tick(true, 7);
        assert!(flat(&crawling(&crawl, 7, Style::default())).contains(glyph::BUG));
        for _ in 0..7 {
            crawl.tick(true, 7);
        }
        assert!(flat(&crawling(&crawl, 7, Style::default())).contains(glyph::BUG_LONE));
    }

    /// A resize that shrinks the terrarium never leaves the bug outside it:
    /// the frame painted before the next tick already draws it at the new
    /// wall, and the tick then keeps it there — moving or at rest.
    #[test]
    fn a_shrinking_terminal_carries_the_bug_with_its_wall() {
        for busy in [true, false] {
            let mut crawl = Crawl::default();
            path(&mut crawl, 100, true, roam_bound(120));
            // Painted at the narrow width before any tick has run.
            let row = flat(&line(&crawl, 40).spans);
            assert!(row.contains(glyph::BUG), "the bug is on screen: {row:?}");
            assert_eq!(row.trim_end().len(), 38, "inside the right margin");
            crawl.tick(busy, roam_bound(40));
            assert!(crawl.pos <= roam_bound(40));
        }
    }

    /// Widening the terminal leaves the bug where it is.
    #[test]
    fn a_growing_terminal_does_not_move_the_bug() {
        let mut crawl = Crawl::default();
        path(&mut crawl, 20, true, roam_bound(40));
        crawl.tick(false, roam_bound(120));
        assert_eq!(crawl.pos, 20);
    }

    /// Busy crawls a cell per tick; at rest the bug holds its place.
    #[test]
    fn the_bug_crawls_only_while_busy() {
        let mut crawl = Crawl::default();
        path(&mut crawl, 10, true, 40);
        assert_eq!(crawl.pos, 10, "busy: 10 ticks cover 10 cells");
        path(&mut crawl, 20, false, 40);
        assert_eq!(crawl.pos, 10, "rest: the bug stays where the turn left it");
    }

    /// The default coat is the soft brand lime; a caller can pick another.
    #[test]
    fn the_coat_defaults_to_brand_red_and_is_configurable() {
        let bug_style = |l: Line| {
            l.spans
                .iter()
                .find(|s| s.content.contains(glyph::BUG) || s.content.contains(glyph::BUG_LONE))
                .map(|s| s.style)
                .expect("a bug span")
        };
        let crawl = Crawl::default();
        assert_eq!(bug_style(line(&crawl, 80)).fg, Some(theme::brand_soft()));
        assert_eq!(
            bug_style(line_in(&crawl, 80, theme::cocoon())).fg,
            Some(theme::cocoon())
        );
    }

    fn flat(spans: &[Span]) -> String {
        spans.iter().map(|s| s.content.clone()).collect()
    }
}
