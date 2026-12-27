package com.ichq1069.tekongfire;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** 业务接口层：被 LocalApiServer 调用，供 Web UI 通过 HTTP 访问。 */
public class AppApi {
    private static final int REQ_PICK_PHOTO = 2001;
    private static final int REQ_CAMERA = 2002;
    private static final int REQ_IMPORT_FILE = 2003;
    private static final int REQ_SAVE_FILE = 2004;

    private final MainActivity activity;
    private final SqliteStore store;
    private final AppPrefs prefs;
    private final LanShareService lan;
    private android.net.wifi.WifiManager.MulticastLock multicastLock;

    private static class Pending {
        CompletableFuture<JSONObject> future;
        String kind;
        String filename;
        byte[] data;
        String cameraPath;
    }
    private Pending pending;

    public AppApi(MainActivity activity) {
        this.activity = activity;
        this.prefs = new AppPrefs(activity);
        this.store = new SqliteStore(activity);
        this.lan = new LanShareService(store, ProjectModel.ANDROID_VERSION, prefs.peerId(), prefs.peerName(), prefs.lanPort(), LanShareService.UDP_PORT);
    }

    public void init() {
        if (prefs.lanEnabled()) {
            try {
                acquireMulticast();
                if (!lan.start()) prefs.setLanEnabled(false);
            } catch (Exception e) {
                prefs.setLanEnabled(false);
            }
        }
    }

    public void shutdown() {
        try { lan.stop(); } catch (Exception ignore) {}
        releaseMulticast();
    }

    private void acquireMulticast() {
        try {
            if (multicastLock == null) {
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    multicastLock = wm.createMulticastLock("tekong-fire-lan");
                    multicastLock.setReferenceCounted(false);
                }
            }
            if (multicastLock != null && !multicastLock.isHeld()) multicastLock.acquire();
        } catch (Exception ignore) {}
    }

    private void releaseMulticast() {
        try { if (multicastLock != null && multicastLock.isHeld()) multicastLock.release(); } catch (Exception ignore) {}
    }

    /* ============================== 路由 ============================== */

    public JSONObject handle(String action, JSONObject args) {
        try {
            switch (action) {
                case "appInfo": return appInfo();
                case "projectsList": return projectsList();
                case "projectCreate": return projectCreate(args);
                case "projectLoad": return projectLoad(args);
                case "projectSave": return projectSave(args);
                case "projectRename": return projectRename(args);
                case "projectDelete": return projectDelete(args);
                case "projectImportText": return projectImportText(args);
                case "shareToggle": return shareToggle(args);
                case "lanStatus": return lan.status();
                case "lanRefresh": return lan.status();
                case "lanSetEnabled": return lanSetEnabled(args.optBoolean("enabled", false));
                case "lanSetPeerName": return lanSetPeerName(args.optString("name", ""));
                case "lanFetchProject": return lan.fetchShare(args.optString("peerId", ""), args.optString("shareId", ""));
                case "lanFetchLog": return lan.fetchLog(args.optString("peerId", ""), args.optString("shareId", ""));
                case "lanPushProject": return lanPush(args);
                case "lanLocalLogs": return lanLocalLogs(args);
                case "lanAddManual": return lan.probePeer(args.optString("addr", ""));
                case "lanRemoveManual": return lan.removeManual(args.optString("peerId", ""));
                case "settingsGet": return settingsGet();
                case "settingsSet": return settingsSet(args);
                case "pickPhoto": return pickPhoto(args);
                case "importProjectFile": return importProjectFile();
                case "saveFile": return saveFile(args);
                case "lanExport": return lanExport(args);
                case "copyText": return copyText(args);
                default: return err("未知接口：" + action);
            }
        } catch (Exception e) {
            return err(e.getMessage() == null ? String.valueOf(e) : e.getMessage());
        }
    }

    private static JSONObject err(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg == null ? "未知错误" : msg); } catch (Exception ignore) {}
        return o;
    }

    private static JSONArray toJsonArray(List<Map<String, Object>> list) {
        JSONArray arr = new JSONArray();
        if (list != null) for (Map<String, Object> m : list) arr.put(new JSONObject(m));
        return arr;
    }

    /* ============================== 基本信息 / 项目 ============================== */

    private JSONObject appInfo() {
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true).put("name", ProjectModel.APP_NAME).put("version", ProjectModel.ANDROID_VERSION)
                    .put("versionDisplay", ProjectModel.VERSION_DISPLAY).put("peerId", prefs.peerId())
                    .put("peerName", prefs.peerName()).put("platform", "android")
                    .put("package", activity.getPackageName());
        } catch (Exception ignore) {}
        return r;
    }

    private JSONObject projectsList() {
        JSONObject r = new JSONObject();
        try {
            JSONArray arr = new JSONArray();
            for (Map<String, Object> row : store.list()) arr.put(ProjectModel.info(row));
            r.put("ok", true).put("projects", arr);
        } catch (Exception e) {
            r = err(e.getMessage());
            try { r.put("projects", new JSONArray()); } catch (Exception ignore) {}
        }
        return r;
    }

    private JSONObject projectCreate(JSONObject args) {
        String name = ProjectModel.sanitizeName(args.optString("name", ""));
        JSONObject info = args.optJSONObject("info");
        String json = ProjectModel.blankProjectJson(name, info);
        Map<String, Object> res = store.create(name, json);
        JSONObject r = new JSONObject(res);
        try {
            r.put("folder", res.get("folder"));
            r.put("name", res.get("name"));
            r.put("text", json);
        } catch (Exception ignore) {}
        return r;
    }

    private JSONObject projectLoad(JSONObject args) {
        String id = args.optString("id", "");
        Map<String, Object> row = store.get(id);
        if (row == null) return err("项目不存在（可能已删除）");
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true).put("folder", row.get("id")).put("name", row.get("name"))
                    .put("text", row.get("json")).put("shared", ProjectModel.bool(row.get("shared")))
                    .put("shareRev", (int) ProjectModel.lng(row.get("share_rev")))
                    .put("shareUpdatedAt", ProjectModel.lng(row.get("share_updated_at")))
                    .put("updatedAt", ProjectModel.lng(row.get("updated_at")))
                    .put("revision", (int) ProjectModel.lng(row.get("revision")));
        } catch (Exception ignore) {}
        return r;
    }

    private JSONObject projectSave(JSONObject args) {
        String id = args.optString("id", "");
        String text = args.optString("text", "");
        Integer baseRev = null;
        if (args.has("baseRev") && !args.isNull("baseRev")) {
            try { baseRev = args.getInt("baseRev"); } catch (Exception ignore) {}
        }
        boolean force = args.optBoolean("force", false);
        Map<String, Object> res = store.save(id, text, baseRev, force, "安卓保存", "local", prefs.peerName(), "");
        if (ProjectModel.bool(res.get("ok")) && ProjectModel.bool(res.get("shared"))) {
            try { lan.nudge(); } catch (Exception ignore) {}
        }
        return new JSONObject(res);
    }

    private JSONObject projectRename(JSONObject args) {
        Map<String, Object> res = store.rename(args.optString("id", ""), args.optString("name", ""));
        return new JSONObject(res);
    }

    private JSONObject projectDelete(JSONObject args) {
        Map<String, Object> res = store.delete(args.optString("id", ""));
        return new JSONObject(res);
    }

    private JSONObject projectImportText(JSONObject args) {
        String text = args.optString("text", "");
        String name = args.optString("name", "");
        try {
            JSONObject data = new JSONObject(text);
            if (!data.has("pages")) return err("不是有效的特控火调勘查通项目文件");
            if (name.trim().isEmpty()) name = data.optString("projectName", "导入项目");
        } catch (Exception e) {
            return err("不是有效的特控火调勘查通项目文件");
        }
        Map<String, Object> res = store.create(ProjectModel.sanitizeName(name), text);
        JSONObject r = new JSONObject(res);
        try { r.put("text", text); } catch (Exception ignore) {}
        return r;
    }

    private JSONObject shareToggle(JSONObject args) {
        String id = args.optString("id", "");
        boolean shared = args.optBoolean("shared", false);
        Map<String, Object> res = store.setShared(id, shared, "local", prefs.peerName(), "");
        if (ProjectModel.bool(res.get("ok"))) {
            try { lan.nudge(); } catch (Exception ignore) {}
        }
        return new JSONObject(res);
    }

    /* ============================== 局域网 ============================== */

    private synchronized JSONObject lanSetEnabled(boolean enabled) {
        prefs.setLanEnabled(enabled);
        if (enabled) {
            acquireMulticast();
            if (!lan.start()) prefs.setLanEnabled(false);
        } else {
            lan.stop();
            releaseMulticast();
        }
        return lan.status();
    }

    private JSONObject lanSetPeerName(String name) {
        String nm = name == null ? "" : name.trim();
        if (nm.length() > 40) nm = nm.substring(0, 40);
        if (nm.isEmpty()) return err("设备名称不能为空");
        prefs.setPeerName(nm);
        lan.setPeerName(nm);
        JSONObject r = new JSONObject();
        try { r.put("ok", true).put("peerName", nm); } catch (Exception ignore) {}
        return r;
    }

    private JSONObject lanPush(JSONObject args) {
        String peerId = args.optString("peerId", "");
        String shareId = args.optString("shareId", "");
        String text = args.optString("text", "");
        Integer baseRev = null;
        if (args.has("baseRev") && !args.isNull("baseRev")) {
            try { baseRev = args.getInt("baseRev"); } catch (Exception ignore) {}
        }
        return lan.pushShare(peerId, shareId, text, baseRev, args.optString("note", ""));
    }

    private JSONObject lanLocalLogs(JSONObject args) {
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true).put("logs", toJsonArray(store.logs(args.optString("id", ""), 100)));
        } catch (Exception e) {
            return err(e.getMessage());
        }
        return r;
    }

    private JSONObject lanExport(JSONObject args) {
        if (!lan.isRunning()) return err("局域网服务未开启，请先在「局域网」页开启或重试");
        String filename = safeFilename(args.optString("filename", "导出文件"));
        String mime = args.optString("mime", "application/octet-stream");
        byte[] data;
        if (args.has("base64")) {
            try { data = Base64.decode(args.optString("base64", ""), Base64.DEFAULT); }
            catch (Exception e) { return err("文件内容编码无效"); }
        } else {
            data = args.optString("text", "").getBytes(StandardCharsets.UTF_8);
        }
        if (data.length > 64 * 1024 * 1024) return err("文件超过 64MB 限制");
        String token = lan.addExport(filename, mime, data);
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true).put("token", token).put("filename", filename)
                    .put("urls", lan.exportUrls(token, filename)).put("port", lan.getPort());
        } catch (Exception ignore) {}
        return r;
    }

    private JSONObject settingsGet() {
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true);
            r.put("peerName", prefs.peerName());
            r.put("version", ProjectModel.ANDROID_VERSION);
            r.put("versionDisplay", ProjectModel.VERSION_DISPLAY);
            r.put("package", activity.getPackageName());
            r.put("projectCount", store.count());
            r.put("dbPath", activity.getDatabasePath("tekong_fire_android.db").getAbsolutePath());
            r.put("lan", lan.status());
        } catch (Exception e) {
            return err(e.getMessage());
        }
        return r;
    }

    private JSONObject settingsSet(JSONObject args) {
        if (args.has("peerName")) {
            JSONObject r = lanSetPeerName(args.optString("peerName", ""));
            if (!r.optBoolean("ok", false)) return r;
        }
        return settingsGet();
    }

    private JSONObject copyText(JSONObject args) {
        try {
            ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null) return err("系统剪贴板不可用");
            cm.setPrimaryClip(ClipData.newPlainText("text", args.optString("text", "")));
            return new JSONObject().put("ok", true);
        } catch (Exception e) {
            return err("复制失败：" + e.getMessage());
        }
    }

    /* ============================== 系统选择器（异步等待结果） ============================== */

    private synchronized CompletableFuture<JSONObject> begin(String kind) {
        if (pending != null && pending.future != null && !pending.future.isDone()) {
            throw new IllegalStateException("已有等待中的拍照或文件操作，请先完成或返回");
        }
        Pending p = new Pending();
        p.kind = kind;
        p.future = new CompletableFuture<>();
        pending = p;
        return p.future;
    }

    private JSONObject waitFuture(CompletableFuture<JSONObject> fut) {
        try {
            return fut.get(600, TimeUnit.SECONDS);
        } catch (Exception e) {
            synchronized (this) {
                if (pending != null && pending.future == fut) pending = null;
            }
            return err("操作超时或已取消");
        }
    }

    private void launch(Intent it, int code) {
        activity.runOnUiThread(() -> {
            try {
                activity.startActivityForResult(it, code);
            } catch (Exception e) {
                Pending p;
                synchronized (AppApi.this) {
                    p = pending;
                    pending = null;
                }
                if (p != null && p.future != null) p.future.complete(err("无法启动系统界面：" + e.getMessage()));
            }
        });
    }

    private JSONObject pickPhoto(JSONObject args) {
        String source = args.optString("source", "gallery");
        boolean camera = "camera".equals(source);
        CompletableFuture<JSONObject> fut = begin(camera ? "camera" : "photo_gallery");
        if (camera) {
            File dir = new File(activity.getCacheDir(), "cam");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "cam_" + System.currentTimeMillis() + ".jpg");
            synchronized (this) { pending.cameraPath = f.getAbsolutePath(); }
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", f);
            Intent it = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            it.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            it.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            it.setClipData(ClipData.newRawUri("output", uri));
            launch(it, REQ_CAMERA);
        } else {
            Intent it = new Intent(Intent.ACTION_GET_CONTENT);
            it.setType("image/*");
            it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            it.addCategory(Intent.CATEGORY_OPENABLE);
            launch(Intent.createChooser(it, "选择现场照片"), REQ_PICK_PHOTO);
        }
        return waitFuture(fut);
    }

    private JSONObject importProjectFile() {
        CompletableFuture<JSONObject> fut = begin("import");
        Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("*/*");
        it.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
        launch(it, REQ_IMPORT_FILE);
        return waitFuture(fut);
    }

    private JSONObject saveFile(JSONObject args) {
        String filename = safeFilename(args.optString("filename", "导出文件"));
        String mime = args.optString("mime", "application/octet-stream");
        byte[] data;
        if (args.has("base64")) {
            try { data = Base64.decode(args.optString("base64", ""), Base64.DEFAULT); }
            catch (Exception e) { return err("文件内容编码无效"); }
        } else {
            data = args.optString("text", "").getBytes(StandardCharsets.UTF_8);
        }
        CompletableFuture<JSONObject> fut = begin("save");
        synchronized (this) {
            pending.data = data;
            pending.filename = filename;
        }
        Intent it = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType(mime);
        it.putExtra(Intent.EXTRA_TITLE, filename);
        launch(it, REQ_SAVE_FILE);
        return waitFuture(fut);
    }

    /** 由 MainActivity.onActivityResult 调用。 */
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        Pending p;
        synchronized (this) {
            p = pending;
            pending = null;
        }
        if (p == null || p.future == null) return;
        JSONObject res = new JSONObject();
        try {
            if (requestCode == REQ_SAVE_FILE) {
                if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                    Uri uri = data.getData();
                    try (OutputStream os = activity.getContentResolver().openOutputStream(uri)) {
                        if (os == null) throw new IOException("无法写入所选位置");
                        os.write(p.data == null ? new byte[0] : p.data);
                        os.flush();
                    }
                    res.put("ok", true).put("uri", uri.toString());
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_IMPORT_FILE) {
                if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                    Uri uri = data.getData();
                    byte[] raw = readUri(uri, 64 * 1024 * 1024);
                    res.put("ok", true).put("name", displayName(uri)).put("text", new String(raw, StandardCharsets.UTF_8));
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_CAMERA) {
                if (resultCode == Activity.RESULT_OK) {
                    File f = new File(p.cameraPath);
                    if (!f.exists() || f.length() == 0) {
                        res.put("ok", false).put("error", "未获取到照片（相机可能被取消）");
                    } else {
                        JSONObject ph = compressFile(f, "现场照片_" + System.currentTimeMillis() + ".jpg");
                        JSONArray arr = new JSONArray();
                        if (ph != null) arr.put(ph);
                        if (arr.length() == 0) res.put("ok", false).put("error", "照片读取失败");
                        else res.put("ok", true).put("photos", arr);
                    }
                    try { f.delete(); } catch (Exception ignore) {}
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_PICK_PHOTO) {
                if (resultCode == Activity.RESULT_OK && data != null) {
                    List<Uri> uris = new ArrayList<>();
                    ClipData cd = data.getClipData();
                    if (cd != null) {
                        for (int i = 0; i < cd.getItemCount() && uris.size() < 9; i++) {
                            Uri u = cd.getItemAt(i).getUri();
                            if (u != null) uris.add(u);
                        }
                    }
                    Uri single = data.getData();
                    if (single != null && uris.isEmpty()) uris.add(single);
                    JSONArray arr = new JSONArray();
                    for (Uri u : uris) {
                        try {
                            JSONObject ph = compressUri(u);
                            if (ph != null) arr.put(ph);
                        } catch (Exception ignore) {}
                    }
                    if (arr.length() == 0) res.put("ok", false).put("error", "照片读取失败");
                    else res.put("ok", true).put("photos", arr);
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else {
                res.put("ok", false).put("error", "未知操作");
            }
        } catch (Exception e) {
            res = err("处理失败：" + (e.getMessage() == null ? String.valueOf(e) : e.getMessage()));
        }
        p.future.complete(res);
    }

    private String displayName(Uri uri) {
        try (android.database.Cursor c = activity.getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String n = c.getString(idx);
                    if (n != null && !n.isEmpty()) return n;
                }
            }
        } catch (Exception ignore) {}
        String s = uri.getLastPathSegment();
        return s == null ? "项目.fsp" : s;
    }

    private static byte[] readUri(InputStream is, int max) throws Exception {
        if (is == null) return new byte[0];
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) {
                bo.write(buf, 0, n);
                if (bo.size() > max) throw new Exception("文件超过 64MB 限制");
            }
            return bo.toByteArray();
        } finally {
            try { is.close(); } catch (Exception ignore) {}
        }
    }

    private byte[] readUri(Uri uri, int max) throws Exception {
        return readUri(activity.getContentResolver().openInputStream(uri), max);
    }

    private JSONObject compressUri(Uri uri) throws Exception {
        File tmp = new File(activity.getCacheDir(), "pick_" + System.currentTimeMillis() + ".jpg");
        try {
            byte[] raw = readUri(uri, 64 * 1024 * 1024);
            try (FileOutputStream fo = new FileOutputStream(tmp)) { fo.write(raw); }
            return compressFile(tmp, "照片_" + System.currentTimeMillis() + ".jpg");
        } finally {
            try { tmp.delete(); } catch (Exception ignore) {}
        }
    }

    private JSONObject compressFile(File f, String name) throws Exception {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
        if (opts.outWidth <= 0 || opts.outHeight <= 0) return null;
        int maxSide = Math.max(opts.outWidth, opts.outHeight);
        int sample = 1;
        while (maxSide / (sample * 2) >= 2000) sample *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
        if (bmp == null) return null;
        int orient = ExifInterface.ORIENTATION_NORMAL;
        try {
            ExifInterface ex = new ExifInterface(f.getAbsolutePath());
            orient = ex.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        } catch (Exception ignore) {}
        Matrix m = new Matrix();
        switch (orient) {
            case ExifInterface.ORIENTATION_ROTATE_90: m.postRotate(90); break;
            case ExifInterface.ORIENTATION_ROTATE_180: m.postRotate(180); break;
            case ExifInterface.ORIENTATION_ROTATE_270: m.postRotate(270); break;
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: m.postScale(1, -1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: m.postRotate(90); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: m.postRotate(270); m.postScale(-1, 1); break;
            default: break;
        }
        if (!m.isIdentity()) {
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (rotated != bmp) { bmp.recycle(); bmp = rotated; }
        }
        int w = bmp.getWidth(), h = bmp.getHeight();
        float sc = Math.min(1f, 1600f / Math.max(w, h));
        if (sc < 1f) {
            int nw = Math.max(1, Math.round(w * sc)), nh = Math.max(1, Math.round(h * sc));
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
            bmp.recycle();
            bmp = scaled;
        }
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 82, bo);
        byte[] data = bo.toByteArray();
        float ts = Math.min(1f, 240f / Math.max(bmp.getWidth(), bmp.getHeight()));
        int tw = Math.max(1, Math.round(bmp.getWidth() * ts)), th = Math.max(1, Math.round(bmp.getHeight() * ts));
        Bitmap tb = Bitmap.createScaledBitmap(bmp, tw, th, true);
        ByteArrayOutputStream tbo = new ByteArrayOutputStream();
        tb.compress(Bitmap.CompressFormat.JPEG, 70, tbo);
        if (tb != bmp) tb.recycle();
        JSONObject ph = new JSONObject();
        ph.put("id", ProjectModel.newId("ph"));
        ph.put("name", name);
        ph.put("addedAt", System.currentTimeMillis());
        ph.put("caption", "");
        ph.put("width", bmp.getWidth());
        ph.put("height", bmp.getHeight());
        ph.put("size", data.length);
        ph.put("dataUrl", "data:image/jpeg;base64," + Base64.encodeToString(data, Base64.NO_WRAP));
        ph.put("thumb", "data:image/jpeg;base64," + Base64.encodeToString(tbo.toByteArray(), Base64.NO_WRAP));
        bmp.recycle();
        return ph;
    }

    private static String safeFilename(String name) {
        String s = name == null ? "" : name.trim();
        s = s.replaceAll("[\\\\/:*?\"<>|\\r\\n\\t]", "_");
        s = s.replaceAll("^[. ]+|[. ]+$", "");
        if (s.isEmpty()) s = "导出文件";
        if (s.length() > 120) s = s.substring(0, 120);
        return s;
    }
}
