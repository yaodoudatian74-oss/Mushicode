package io.mushicode.app;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.Locale;

/**
 * Lists the projects in Android's own Files app, to copy work in and out.
 *
 * <p>Only the projects folder: settings and keys sit outside it. A document's
 * id is its path below that folder.
 */
public final class ProjectsProvider extends DocumentsProvider {
    static final String AUTHORITY = "io.mushicode.app.projects";

    private static final String[] ROOT_COLUMNS = {
        Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_TITLE, Root.COLUMN_ICON,
        Root.COLUMN_FLAGS,
    };
    private static final String[] DOCUMENT_COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_FLAGS,
    };

    private File root;

    @Override
    public boolean onCreate() {
        root = new Home(getContext()).projects;
        return true;
    }

    static String mimeType(File file) {
        String name = file.getName();
        String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (extension) {
            case "js":
            case "mjs":
                return "text/javascript";
            case "json":
                return "application/json";
            case "wasm":
                return "application/wasm";
            case "md":
                return "text/plain";
            default:
                String known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                return known == null ? "application/octet-stream" : known;
        }
    }

    private File find(String id) throws FileNotFoundException {
        root.mkdirs();
        File file = Home.inside(root, id);
        if (file == null) throw new FileNotFoundException(id);
        return file;
    }

    private void add(MatrixCursor cursor, String id, File file) {
        boolean folder = file.isDirectory();
        int flags = folder ? Document.FLAG_DIR_SUPPORTS_CREATE : Document.FLAG_SUPPORTS_WRITE;
        if (!folder) flags |= Document.FLAG_SUPPORTS_DELETE;
        cursor.newRow()
                .add(Document.COLUMN_DOCUMENT_ID, id)
                .add(Document.COLUMN_DISPLAY_NAME, id.equals(".") ? "Mushi Code" : file.getName())
                .add(Document.COLUMN_MIME_TYPE, folder ? Document.MIME_TYPE_DIR : mimeType(file))
                .add(Document.COLUMN_SIZE, folder ? null : file.length())
                .add(Document.COLUMN_LAST_MODIFIED, file.lastModified())
                .add(Document.COLUMN_FLAGS, flags);
    }

    @Override
    public Cursor queryRoots(String[] projection) {
        MatrixCursor cursor = new MatrixCursor(projection != null ? projection : ROOT_COLUMNS);
        cursor.newRow()
                .add(Root.COLUMN_ROOT_ID, "projects")
                .add(Root.COLUMN_DOCUMENT_ID, ".")
                .add(Root.COLUMN_TITLE, "Mushi Code")
                .add(Root.COLUMN_ICON, R.drawable.ic_launcher)
                .add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE | Root.FLAG_SUPPORTS_IS_CHILD);
        return cursor;
    }

    @Override
    public Cursor queryDocument(String id, String[] projection) throws FileNotFoundException {
        MatrixCursor cursor = new MatrixCursor(projection != null ? projection : DOCUMENT_COLUMNS);
        add(cursor, id, find(id));
        return cursor;
    }

    @Override
    public Cursor queryChildDocuments(String parent, String[] projection, String order)
            throws FileNotFoundException {
        MatrixCursor cursor = new MatrixCursor(projection != null ? projection : DOCUMENT_COLUMNS);
        File[] children = find(parent).listFiles();
        for (File child : children == null ? new File[0] : children) {
            String id = parent.equals(".") ? child.getName() : parent + "/" + child.getName();
            // Skips links that lead out of the folder.
            if (Home.inside(root, id) != null) add(cursor, id, child);
        }
        return cursor;
    }

    @Override
    public boolean isChildDocument(String parent, String id) {
        return parent.equals(".") || id.startsWith(parent + "/");
    }

    @Override
    public ParcelFileDescriptor openDocument(String id, String mode, CancellationSignal signal)
            throws FileNotFoundException {
        return ParcelFileDescriptor.open(find(id), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public String createDocument(String parent, String mime, String name)
            throws FileNotFoundException {
        File folder = find(parent);
        String clean = name.replace('/', '_');
        File file = new File(folder, clean);
        for (int n = 2; file.exists(); n++) {
            int dot = clean.lastIndexOf('.');
            file = new File(folder, dot > 0
                    ? clean.substring(0, dot) + " (" + n + ")" + clean.substring(dot)
                    : clean + " (" + n + ")");
        }
        try {
            boolean made = Document.MIME_TYPE_DIR.equals(mime) ? file.mkdir()
                    : file.createNewFile();
            if (!made) throw new FileNotFoundException(name);
        } catch (IOException e) {
            throw new FileNotFoundException(e.getMessage());
        }
        return parent.equals(".") ? file.getName() : parent + "/" + file.getName();
    }

    @Override
    public void deleteDocument(String id) throws FileNotFoundException {
        if (!find(id).delete()) throw new FileNotFoundException(id);
    }
}
