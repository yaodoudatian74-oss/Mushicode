package io.mushicode.app;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** A picked picture, copied into the project at a size a model accepts. */
final class Attachment {
    private static final int LONGEST = 1280;

    private Attachment() {}

    /** Saves {@code picture} and returns its path inside the project. */
    static String save(ContentResolver resolver, Uri picture, File project) throws IOException {
        Bitmap bitmap = Build.VERSION.SDK_INT >= 28 ? decode(resolver, picture)
                : decodeOld(resolver, picture);
        return keep(bitmap, project);
    }

    /** Writes {@code bitmap} into the project and returns its path there. */
    static String keep(Bitmap bitmap, File project) throws IOException {
        File folder = new File(project, "attachments");
        folder.mkdirs();
        String name = "image-" + System.currentTimeMillis() + ".jpg";
        try (OutputStream out = new FileOutputStream(new File(folder, name))) {
            bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
        }
        return "attachments/" + name;
    }

    /** Also turns a photo the way the camera was held. */
    private static Bitmap decode(ContentResolver resolver, Uri picture) throws IOException {
        return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, picture),
                (decoder, info, source) -> {
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    int width = info.getSize().getWidth();
                    int height = info.getSize().getHeight();
                    int longest = Math.max(width, height);
                    if (longest > LONGEST) {
                        decoder.setTargetSize(Math.max(1, width * LONGEST / longest),
                                Math.max(1, height * LONGEST / longest));
                    }
                });
    }

    private static Bitmap decodeOld(ContentResolver resolver, Uri picture) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream in = resolver.openInputStream(picture)) {
            BitmapFactory.decodeStream(in, null, options);
        }
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > LONGEST) {
            options.inSampleSize *= 2;
        }
        try (InputStream in = resolver.openInputStream(picture)) {
            Bitmap bitmap = BitmapFactory.decodeStream(in, null, options);
            if (bitmap == null) throw new IOException("not a picture");
            return bitmap;
        }
    }
}
