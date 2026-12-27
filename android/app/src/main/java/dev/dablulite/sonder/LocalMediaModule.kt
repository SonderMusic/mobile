package dev.dablulite.sonder

import android.net.Uri
import android.provider.DocumentsContract
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap

/**
 * Minimal Storage Access Framework bridge used by the local media scanner.
 *
 * Folder selection is handled by @react-native-documents/picker, which takes a
 * persistable URI permission for the selected tree. This module only needs to
 * list a tree/document URI and read arbitrary byte ranges from it – the tag
 * parsing itself lives in JavaScript so iOS can share the same code.
 */
class LocalMediaModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "LocalMediaModule"
        private val CHILD_PROJECTION = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        )
    }

    override fun getName() = "LocalMediaModule"

    @ReactMethod
    fun listDirectory(uriString: String, promise: Promise) {
        try {
            val uri = Uri.parse(uriString)
            val context = reactApplicationContext
            val resolver = context.contentResolver

            // A picked folder is a tree URI; entries discovered while walking
            // it are document URIs built under the same tree. Inspect the path
            // instead of the segment count because document IDs may contain
            // slashes.
            val documentId =
                if (uri.pathSegments.contains("document")) {
                    DocumentsContract.getDocumentId(uri)
                } else {
                    DocumentsContract.getTreeDocumentId(uri)
                }

            val childrenUri =
                DocumentsContract.buildChildDocumentsUriUsingTree(uri, documentId)
            val result: WritableArray = Arguments.createArray()

            resolver.query(childrenUri, CHILD_PROJECTION, null, null, null)?.use { cursor ->
                val idIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                val nameIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                val mimeIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                val sizeIndex = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                val modifiedIndex =
                    cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)

                while (cursor.moveToNext()) {
                    val childId = cursor.getString(idIndex) ?: continue
                    val name = cursor.getString(nameIndex) ?: ""
                    val mime = cursor.getString(mimeIndex) ?: ""
                    val childUri = DocumentsContract.buildDocumentUriUsingTree(uri, childId)

                    val entry: WritableMap = Arguments.createMap()
                    entry.putString("uri", childUri.toString())
                    entry.putString("name", name)
                    entry.putString("mime", mime)
                    entry.putString(
                        "type",
                        if (mime == DocumentsContract.Document.MIME_TYPE_DIR) "directory" else "file",
                    )
                    entry.putDouble(
                        "size",
                        if (sizeIndex >= 0 && !cursor.isNull(sizeIndex))
                            cursor.getLong(sizeIndex).toDouble()
                        else 0.0,
                    )
                    entry.putDouble(
                        "modifiedAt",
                        if (modifiedIndex >= 0 && !cursor.isNull(modifiedIndex))
                            cursor.getLong(modifiedIndex).toDouble()
                        else 0.0,
                    )
                    result.pushMap(entry)
                }
            }

            promise.resolve(result)
        } catch (error: Exception) {
            promise.reject("local_media_list_failed", error)
        }
    }

    @ReactMethod
    fun readFileBase64(
        uriString: String,
        offset: Double,
        length: Double,
        promise: Promise,
    ) {
        try {
            val uri = Uri.parse(uriString)
            val input = reactApplicationContext.contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Unable to open $uriString")

            input.use { stream ->
                var remaining = offset.toLong()
                val scratch = ByteArray(8192)
                while (remaining > 0) {
                    val skipped = stream.skip(remaining)
                    if (skipped > 0) {
                        remaining -= skipped
                        continue
                    }

                    // Some providers return 0 from skip() even at a valid
                    // position; fall back to reading so ranges stay correct.
                    val toRead = minOf(remaining, scratch.size.toLong()).toInt()
                    val read = stream.read(scratch, 0, toRead)
                    if (read < 0) break
                    remaining -= read
                }

                val requested = length.toInt().coerceAtLeast(0)
                val buffer = ByteArray(requested)
                var read = 0
                while (read < requested) {
                    val count = stream.read(buffer, read, requested - read)
                    if (count < 0) break
                    read += count
                }

                val encoded = Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP)
                promise.resolve(encoded)
            }
        } catch (error: Exception) {
            promise.reject("local_media_read_failed", error)
        }
    }
}
