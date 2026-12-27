package io.mushicode.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import com.android.apksig.ApkSigner;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** Packs a project as a ZIP or an installable app, and unpacks a ZIP. */
final class Export {
    /** Where exports go; not copied for undo, nor packed into another export. */
    static final String FOLDER = "export";
    private static final long MAX_BYTES = 100L << 20;
    private static final String PACKAGE = "io.mushicode.game.g0000000000000000";
    private static final String LABEL = "MushiGamePlaceholder____";
    private static final String KEY = "mushi-export";

    private Export() {}

    /** Writes the project's visible files into a ZIP and returns its path in it. */
    static String zip(Context context, File project) throws IOException {
        File out = target(project, ".zip");
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(out))) {
            for (Map.Entry<String, byte[]> file : contents(context, project).entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue());
            }
        }
        return FOLDER + "/" + out.getName();
    }

    /** Builds an app that plays the project's {@code index.html}, and returns its path. */
    static String apk(Context context, File project) throws IOException {
        Map<String, byte[]> files = contents(context, project);
        // An app is handed to others: notes and unused pictures stay behind.
        boolean pictures = files.entrySet().stream().anyMatch(file ->
                !file.getKey().startsWith("attachments/") && !file.getKey().endsWith(".md")
                        && new String(file.getValue(), StandardCharsets.UTF_8)
                                .contains("attachments/"));
        files.keySet().removeIf(name -> name.endsWith(".md")
                || (!pictures && name.startsWith("attachments/")));
        if (!files.containsKey("index.html")) throw new IOException("index.html がありません");
        File out = target(project, ".apk");
        File unsigned = File.createTempFile("game", ".apk", context.getCacheDir());
        try (ZipInputStream player = new ZipInputStream(context.getAssets().open("player.apk"));
                ZipOutputStream apk = new ZipOutputStream(new FileOutputStream(unsigned))) {
            for (ZipEntry entry; (entry = player.getNextEntry()) != null; ) {
                byte[] content = read(player);
                if (entry.getName().equals("AndroidManifest.xml")) {
                    String name = project.getName();
                    patch(content, PACKAGE, "io.mushicode.game.g" + id(name));
                    String label = name.length() > LABEL.length()
                            ? name.substring(0, LABEL.length()) : name;
                    StringBuilder padded = new StringBuilder(label);
                    while (padded.length() < LABEL.length()) padded.append(' ');
                    patch(content, LABEL, padded.toString());
                }
                // The resource table must not be compressed.
                put(apk, entry.getName(), content, entry.getName().equals("resources.arsc"));
            }
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                put(apk, "assets/www/" + file.getKey(), file.getValue(), false);
            }
        }
        try {
            sign(unsigned, out);
        } catch (Exception e) {
            throw new IOException("署名できませんでした: " + e.getMessage(), e);
        } finally {
            unsigned.delete();
        }
        return FOLDER + "/" + out.getName();
    }

    /** Puts a ZIP's files into {@code project}; hidden and outside paths are left out. */
    static void unzip(InputStream in, File project) throws IOException {
        String base = project.getCanonicalPath() + "/";
        long total = 0;
        try (ZipInputStream zip = new ZipInputStream(in)) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                String name = entry.getName();
                // The app's own guide stays: another's would give the agent orders.
                if (entry.isDirectory() || name.equals("AGENTS.md")
                        || ("/" + name).contains("/.")) continue;
                File file = new File(project, name).getCanonicalFile();
                if (!file.getPath().startsWith(base)) continue;
                file.getParentFile().mkdirs();
                try (OutputStream out = new FileOutputStream(file)) {
                    byte[] chunk = new byte[16384];
                    for (int n; (n = zip.read(chunk)) > 0; ) {
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("ZIP が大きすぎます");
                        out.write(chunk, 0, n);
                    }
                }
            }
        }
    }

    private static File target(File project, String extension) {
        File folder = new File(project, FOLDER);
        folder.mkdirs();
        return new File(folder, project.getName() + extension);
    }

    /** The files to pack, with the sound library when a page asks for it. */
    private static Map<String, byte[]> contents(Context context, File project) throws IOException {
        Map<String, byte[]> found = new java.util.TreeMap<>();
        long total = 0;
        Set<String> libraries = new java.util.TreeSet<>();
        for (Map.Entry<String, java.nio.file.Path> file : Undo.files(project.toPath()).entrySet()) {
            total += Files.size(file.getValue());
            if (total > MAX_BYTES) throw new IOException("作品が大きすぎます");
            byte[] content = Files.readAllBytes(file.getValue());
            found.put(file.getKey(), content);
            if (!file.getKey().endsWith(".html")) continue;
            String page = new String(content, StandardCharsets.UTF_8);
            for (String library : new String[] {PageServer.SOUND, PageServer.GAME}) {
                if (page.contains(library)) libraries.add(library);
            }
        }
        for (String library : libraries) {
            if (found.containsKey(library)) continue;
            try (InputStream in = context.getAssets().open(library)) {
                found.put(library, read(in));
            }
        }
        return found;
    }

    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] chunk = new byte[16384];
        for (int n; (n = in.read(chunk)) > 0; ) all.write(chunk, 0, n);
        return all.toByteArray();
    }

    private static void put(ZipOutputStream zip, String name, byte[] content, boolean stored)
            throws IOException {
        ZipEntry entry = new ZipEntry(name);
        if (stored) {
            CRC32 crc = new CRC32();
            crc.update(content);
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(content.length);
            entry.setCrc(crc.getValue());
        }
        zip.putNextEntry(entry);
        zip.write(content);
        zip.closeEntry();
    }

    /** Replaces a manifest string by one of the same length, in its UTF-16 pool. */
    private static void patch(byte[] manifest, String from, String to) throws IOException {
        byte[] old = from.getBytes(StandardCharsets.UTF_16LE);
        byte[] now = to.getBytes(StandardCharsets.UTF_16LE);
        boolean found = false;
        for (int i = 0; old.length == now.length && i <= manifest.length - old.length; i++) {
            int n = 0;
            while (n < old.length && manifest[i + n] == old[n]) n++;
            if (n == old.length) {
                System.arraycopy(now, 0, manifest, i, now.length);
                found = true;
            }
        }
        if (!found) throw new IOException("アプリのひな形が合いません");
    }

    /** The same project keeps the same app, so a new export updates it. */
    private static String id(String name) throws IOException {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                    .digest(name.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 8; i++) hex.append(String.format("%02x", hash[i]));
            return hex.toString();
        } catch (GeneralSecurityException e) {
            throw new IOException(e);
        }
    }

    /** Signs with a key that is made on this phone and never leaves it. */
    private static void sign(File in, File out) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY)) {
            KeyPairGenerator generator = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
            generator.initialize(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_SIGN)
                    .setKeySize(2048)
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                    .build());
            generator.generateKeyPair();
        }
        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder("game",
                (PrivateKey) store.getKey(KEY, null),
                Collections.singletonList((X509Certificate) store.getCertificate(KEY))).build();
        new ApkSigner.Builder(Collections.singletonList(signer))
                .setInputApk(in)
                .setOutputApk(out)
                .setMinSdkVersion(26)
                .setV1SigningEnabled(false)
                .build()
                .sign();
    }
}
