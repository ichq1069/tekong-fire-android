package com.ichq1069.tekongfire;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** 业务接口层：被 LocalApiServer 调用，供 Web UI 通过 HTTP 访问。 */
public class AppApi {
    private static final int REQ_PICK_PHOTO = 2001;
    private static final int REQ_CAMERA = 2002;
    private static final int REQ_IMPORT_FILE = 2003;
    private static final int REQ_SAVE_FILE = 2004;
    private static final int REQ_SPEECH = 2005;
    private static final int REQ_VIDEO_CAPTURE = 2006;
    private static final int REQ_PICK_VIDEO = 2007;
    private static final int REQ_RECON_CAPTURE = 2008;
    private static final int REQ_AUDIO_PERM = 2010;
    private static final int REQ_STORAGE_PERM = 2011;
    private static final String WECHAT_PKG = "com.tencent.mm";
    private static final int MAX_VIDEO_BYTES = 20 * 1024 * 1024;

    private final MainActivity activity;
    private final SqliteStore store;
    private final AppPrefs prefs;
    private final LanShareService lan;
    private android.net.wifi.WifiManager.MulticastLock multicastLock;
    private MediaRecorder recorder;
    private String recPath = "";
    private long recStartedAt = 0L;
    private boolean recActive = false;

    private SensorManager sensorMgr;
    private SensorEventListener azListener;
    private volatile float camHeading = Float.NaN; // 相机水平朝向 0..360（自北顺时针），NaN=未知
    private volatile float camTiltZ = 0f;          // 相机朝向（-Z）的世界 Z 分量：-1 向下、+1 向上
    private final float[] azAccel = new float[3];
    private final float[] azMag = new float[3];
    private boolean azHasAccel = false;
    private boolean azHasMag = false;

    private static class Pending {
        CompletableFuture<JSONObject> future;
        String kind;
        String filename;
        byte[] data;
        String cameraPath;
        String videoPath;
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
        stopAzimuthTracking();
        try {
            if (recActive && recorder != null) {
                try { recorder.stop(); } catch (Exception ignore) {}
                try { recorder.release(); } catch (Exception ignore) {}
            }
        } catch (Exception ignore) {}
        recActive = false; recorder = null; recPath = "";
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
                case "pickVideo": return pickVideo(args);
                case "reconCapture": return reconCapture(args);
                case "reconExport": return reconExport(args);
                case "reconDiscard": return reconDiscard(args);
                case "compassNow": return compassNow();
                case "importProjectFile": return importProjectFile();
                case "saveFile": return saveFile(args);
                case "shareFile": return shareFile(args);
                case "recordStart": return recordStart();
                case "recordStop": return recordStop(args);
                case "speechToText": return speechToText(args);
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
        if (camera) {
            try {
                Intent probe = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                if (probe.resolveActivity(activity.getPackageManager()) == null) {
                    return err("当前手机没有可用的系统相机应用，请改用「从相册选择」");
                }
            } catch (Exception ignore) {}
            // Android 9 及以下写公共相册需要存储权限；拒绝也不影响拍照，只是不写相册
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && !hasLegacyStoragePermission()) ensureLegacyStoragePermission();
            } catch (Exception ignore) {}
        }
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
            startAzimuthTracking();
            launch(it, REQ_CAMERA);
        } else {
            Intent it = new Intent(Intent.ACTION_GET_CONTENT);
            it.setType("image/*");
            it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            it.addCategory(Intent.CATEGORY_OPENABLE);
            launch(Intent.createChooser(it, "选择现场照片"), REQ_PICK_PHOTO);
        }
        JSONObject out = waitFuture(fut);
        if (!out.optBoolean("ok", false)) stopAzimuthTracking();
        return out;
    }

    private JSONObject pickVideo(JSONObject args) {
        String source = args.optString("source", "gallery");
        boolean camera = "camera".equals(source);
        if (camera) {
            try {
                Intent probe = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
                if (probe.resolveActivity(activity.getPackageManager()) == null) {
                    return err("当前手机没有可用的系统相机应用，请改用「从相册选择视频」");
                }
            } catch (Exception ignore) {}
        }
        CompletableFuture<JSONObject> fut = begin(camera ? "video_capture" : "video_gallery");
        if (camera) {
            File dir = new File(activity.getCacheDir(), "vid");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "cap_" + System.currentTimeMillis() + ".mp4");
            synchronized (this) { pending.videoPath = f.getAbsolutePath(); }
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", f);
            Intent it = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
            it.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            it.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1);
            it.putExtra(MediaStore.EXTRA_DURATION_LIMIT, 30);
            it.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            it.setClipData(ClipData.newRawUri("output", uri));
            launch(it, REQ_VIDEO_CAPTURE);
        } else {
            Intent it = new Intent(Intent.ACTION_GET_CONTENT);
            it.setType("video/*");
            it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);
            it.addCategory(Intent.CATEGORY_OPENABLE);
            launch(Intent.createChooser(it, "选择现场视频"), REQ_PICK_VIDEO);
        }
        return waitFuture(fut);
    }

    private JSONObject reconCapture(JSONObject args) {
        CompletableFuture<JSONObject> fut = begin("recon_capture");
        Intent it = new Intent(activity, ReconCaptureActivity.class);
        it.putExtra("sceneName", args.optString("sceneName", ""));
        it.putExtra("operator", args.optString("operator", ""));
        it.putExtra("notes", args.optString("notes", ""));
        it.putExtra("projectName", args.optString("projectName", ""));
        it.putExtra("projectId", args.optString("projectId", ""));
        it.putExtra("scaleLengthMm", args.optDouble("scaleLengthMm", 0.0));
        it.putExtra("wizard", args.optBoolean("wizard", true));
        launch(it, REQ_RECON_CAPTURE);
        return waitFuture(fut);
    }

    private JSONObject reconExport(JSONObject args) {
        String cid = args.optString("captureId", "").trim();
        if (cid.isEmpty() || cid.contains("..") || cid.contains("/") || cid.contains("\\")) return err("采集包标识无效");
        File dir = new File(activity.getFilesDir(), "recon");
        File f = new File(dir, cid + ".tkcap");
        if (!f.isFile() || f.length() == 0) return err("采集包不存在，请重新采集");
        if (f.length() > 180L * 1024L * 1024L) return err("采集包过大，无法通过系统保存对话框导出");
        try {
            byte[] data = new byte[(int) f.length()];
            try (FileInputStream fi = new FileInputStream(f)) {
                int off = 0;
                while (off < data.length) { int n = fi.read(data, off, data.length - off); if (n < 0) break; off += n; }
            }
            CompletableFuture<JSONObject> fut = begin("recon_export");
            synchronized (this) { pending.data = data; pending.filename = cid + ".tkcap"; }
            Intent it = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            it.addCategory(Intent.CATEGORY_OPENABLE);
            it.setType("application/octet-stream");
            it.putExtra(Intent.EXTRA_TITLE, cid + ".tkcap");
            launch(it, REQ_SAVE_FILE);
            return waitFuture(fut);
        } catch (Exception e) {
            return err("读取采集包失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
        }
    }

    private JSONObject reconDiscard(JSONObject args) {
        String cid = args.optString("captureId", "").trim();
        if (cid.isEmpty() || cid.contains("..") || cid.contains("/") || cid.contains("\\")) return err("采集包标识无效");
        try {
            File dir = new File(activity.getFilesDir(), "recon");
            File f = new File(dir, cid + ".tkcap");
            if (f.isFile()) f.delete();
            File d = new File(dir, cid);
            if (d.isDirectory()) deleteRecursive(d);
            JSONObject r = new JSONObject(); r.put("ok", true); return r;
        } catch (Exception e) {
            return err("删除失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
        }
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) { File[] cs = f.listFiles(); if (cs != null) for (File c : cs) deleteRecursive(c); }
        try { f.delete(); } catch (Exception ignore) {}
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

    /**
     * 导出文件直接分享（默认调起微信）：写入缓存 share/ 目录，经 FileProvider 生成 content:// URI，
     * 用 ACTION_SEND 直接发给微信（com.tencent.mm）；未安装微信或微信不接收该类型时退回系统分享面板。
     */
    private JSONObject shareFile(JSONObject args) {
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
        Uri uri;
        try {
            File dir = new File(activity.getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) return err("无法创建分享缓存目录");
            File[] olds = dir.listFiles();
            if (olds != null) {
                for (File old : olds) {
                    try { if (old.isFile()) old.delete(); } catch (Exception ignore) {}
                }
            }
            File f = new File(dir, filename);
            try (FileOutputStream fos = new FileOutputStream(f)) {
                fos.write(data);
                fos.flush();
            }
            uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", f);
        } catch (Exception e) {
            return err("准备分享文件失败：" + (e.getMessage() == null ? String.valueOf(e) : e.getMessage()));
        }
        String target = args.optString("target", "wechat");
        CompletableFuture<JSONObject> fut = new CompletableFuture<>();
        activity.runOnUiThread(() -> {
            try {
                if ("wechat".equalsIgnoreCase(target)) {
                    try {
                        activity.startActivity(wechatShareIntent(mime, uri, filename));
                        fut.complete(new JSONObject().put("ok", true).put("target", "wechat").put("filename", filename));
                        return;
                    } catch (Exception first) {
                        if (!"*/*".equals(mime)) {
                            try {
                                activity.startActivity(wechatShareIntent("*/*", uri, filename));
                                fut.complete(new JSONObject().put("ok", true).put("target", "wechat").put("filename", filename));
                                return;
                            } catch (Exception ignore) {}
                        }
                    }
                }
                Intent chooser = Intent.createChooser(buildShareIntent(mime, uri, filename), "分享 " + filename);
                activity.startActivity(chooser);
                fut.complete(new JSONObject().put("ok", true).put("target", "chooser").put("filename", filename));
            } catch (Exception e) {
                try {
                    fut.complete(err("无法调起分享：" + (e.getMessage() == null ? String.valueOf(e) : e.getMessage())));
                } catch (Exception ignore) {}
            }
        });
        try {
            return fut.get(15, TimeUnit.SECONDS);
        } catch (Exception e) {
            return err("调起分享超时，请重试");
        }
    }

    private Intent wechatShareIntent(String mime, Uri uri, String filename) {
        Intent it = buildShareIntent(mime, uri, filename);
        it.setPackage(WECHAT_PKG);
        return it;
    }

    private Intent buildShareIntent(String mime, Uri uri, String filename) {
        Intent it = new Intent(Intent.ACTION_SEND);
        it.setType(mime);
        it.putExtra(Intent.EXTRA_STREAM, uri);
        it.putExtra(Intent.EXTRA_SUBJECT, filename);
        it.putExtra(Intent.EXTRA_TITLE, filename);
        it.setClipData(ClipData.newRawUri(filename, uri));
        it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return it;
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
        boolean defer = false;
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
                float preHeading = camHeading;
                float preTilt = camTiltZ;
                stopAzimuthTracking();
                if (resultCode == Activity.RESULT_OK) {
                    File f = new File(p.cameraPath);
                    if (!f.exists() || f.length() == 0) {
                        res.put("ok", false).put("error", "未获取到照片（相机可能被取消）");
                        try { f.delete(); } catch (Exception ignore) {}
                    } else {
                        JSONObject ph = compressFile(f, "现场照片_" + System.currentTimeMillis() + ".jpg");
                        JSONArray arr = new JSONArray();
                        if (ph != null) arr.put(ph);
                        final JSONObject fout = new JSONObject();
                        if (arr.length() == 0) {
                            fout.put("ok", false).put("error", "照片读取失败");
                            try { f.delete(); } catch (Exception ignore) {}
                            res = fout;
                        } else {
                            fout.put("ok", true).put("photos", arr);
                            res = fout;
                            final Pending fp = p;
                            final JSONObject fph = ph;
                            final float fpreH = preHeading;
                            final float fpreTilt = preTilt;
                            final long nowMs = System.currentTimeMillis();
                            // 原生相机在前台时已回到本应用，重新采样一次方位（后台期间传感器可能不更新，旧值会滞后/为空）；
                            // 同时把原始照片另存到手机相册，均在后台线程完成，完成后才回传结果。
                            Thread th = new Thread(() -> {
                                try {
                                    float h = fpreH, tz = fpreTilt;
                                    float[] fresh = sampleDirectionOnce(900);
                                    if (fresh != null) { h = fresh[0]; tz = fresh[1]; }
                                    if (fph != null) {
                                        String camDir = directionFromCamera(h, tz);
                                        if (camDir != null) fph.put("direction", camDir);
                                        if (!Float.isNaN(h)) fph.put("azimuth", Math.round(h) % 360);
                                    }
                                } catch (Exception ignore) {}
                                boolean saved = false;
                                try { saved = saveFileToGallery(f, galleryPhotoName(nowMs), nowMs); } catch (Exception ignore) {}
                                try { fout.put("savedToGallery", saved); } catch (Exception ignore) {}
                                try { f.delete(); } catch (Exception ignore) {}
                                fp.future.complete(fout);
                            }, "tk-photo-finish");
                            defer = true;
                            try { th.start(); }
                            catch (Exception e) { defer = false; res = err("照片处理失败：" + e.getMessage()); }
                        }
                    }
                } else {
                    try { if (p.cameraPath != null) new File(p.cameraPath).delete(); } catch (Exception ignore) {}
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
            } else if (requestCode == REQ_VIDEO_CAPTURE) {
                if (resultCode == Activity.RESULT_OK && p.videoPath != null) {
                    File f = new File(p.videoPath);
                    try {
                        if (!f.exists() || f.length() == 0) {
                            res = err("未获取到视频（相机可能被取消）");
                        } else {
                            JSONObject vd = makeVideoFromFile(f, "现场视频_" + System.currentTimeMillis() + ".mp4", "video/mp4");
                            JSONArray arr = new JSONArray();
                            if (vd != null) arr.put(vd);
                            if (arr.length() == 0) res = err("视频读取失败");
                            else res.put("ok", true).put("videos", arr);
                        }
                    } catch (Exception e) {
                        res = err(e.getMessage() == null ? "视频读取失败" : e.getMessage());
                    } finally {
                        try { f.delete(); } catch (Exception ignore) {}
                    }
                } else {
                    try { if (p.videoPath != null) new File(p.videoPath).delete(); } catch (Exception ignore) {}
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_PICK_VIDEO) {
                if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                    Uri u = data.getData();
                    File tmp = new File(activity.getCacheDir(), "pickvid_" + System.currentTimeMillis() + ".tmp");
                    try {
                        byte[] raw = readUri(u, MAX_VIDEO_BYTES, "视频超过 20MB 上限，请缩短时长或重选较小的视频");
                        try (FileOutputStream fo = new FileOutputStream(tmp)) { fo.write(raw); }
                        String mime0 = "";
                        try { mime0 = activity.getContentResolver().getType(u); } catch (Exception ignore) {}
                        if (mime0 == null) mime0 = "";
                        String nm = displayName(u);
                        String ext = videoExtForName(nm);
                        String mime = videoMimeForExt(ext);
                        if (ext.isEmpty()) {
                            ext = videoExtForMime(mime0);
                            if (ext.isEmpty()) throw new Exception("仅支持 mp4 / mov / webm / 3gp / mkv 视频");
                            mime = videoMimeForExt(ext);
                            nm = nm + ext;
                        }
                        JSONObject vd = makeVideoFromFile(tmp, nm, mime);
                        JSONArray arr = new JSONArray();
                        if (vd != null) arr.put(vd);
                        if (arr.length() == 0) res.put("ok", false).put("error", "视频读取失败");
                        else res.put("ok", true).put("videos", arr);
                    } catch (Exception e) {
                        res.put("ok", false).put("error", e.getMessage() == null ? "视频读取失败" : e.getMessage());
                    } finally {
                        try { tmp.delete(); } catch (Exception ignore) {}
                    }
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_RECON_CAPTURE) {
                if (resultCode == Activity.RESULT_OK && data != null) {
                    String sj = data.getStringExtra("summary");
                    if (sj == null || sj.trim().isEmpty()) {
                        res.put("ok", false).put("error", "未返回采集结果");
                    } else {
                        try {
                            JSONObject sum = new JSONObject(sj);
                            sum.put("ok", true);
                            res = sum;
                        } catch (Exception e) {
                            res.put("ok", false).put("error", "采集结果格式无效");
                        }
                    }
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else if (requestCode == REQ_SPEECH) {
                if (resultCode == Activity.RESULT_OK && data != null) {
                    ArrayList<String> texts = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                    JSONArray arr = new JSONArray();
                    if (texts != null) {
                        for (int i = 0; i < texts.size(); i++) {
                            String t = texts.get(i);
                            if (t != null && !t.trim().isEmpty()) arr.put(t.trim());
                        }
                    }
                    if (arr.length() > 0) {
                        res.put("ok", true).put("text", arr.optString(0, "")).put("texts", arr);
                    } else {
                        res.put("ok", false).put("error", "没有识别到语音内容，请重试或改用文字输入");
                    }
                } else {
                    res.put("ok", false).put("cancelled", true);
                }
            } else {
                res.put("ok", false).put("error", "未知操作");
            }
        } catch (Exception e) {
            res = err("处理失败：" + (e.getMessage() == null ? String.valueOf(e) : e.getMessage()));
        }
        if (!defer) p.future.complete(res);
    }

    /* ============================== 录音 / 语音转文字 ============================== */

    private boolean hasMicPermission() {
        try {
            return ContextCompat.checkSelfPermission(this.activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean ensureMicPermission() {
        if (hasMicPermission()) return true;
        CompletableFuture<JSONObject> fut = begin("permission");
        activity.runOnUiThread(() -> {
            try {
                activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_AUDIO_PERM);
            } catch (Exception e) {
                synchronized (AppApi.this) {
                    if (pending != null && pending.future == fut) pending = null;
                }
                fut.complete(err("无法申请录音权限：" + e.getMessage()));
            }
        });
        JSONObject r = waitFuture(fut);
        return r != null && r.optBoolean("granted", false);
    }

    /** 由 MainActivity.onRequestPermissionsResult 调用。 */
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode != REQ_AUDIO_PERM && requestCode != REQ_STORAGE_PERM) return;
        boolean granted = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        Pending p;
        synchronized (this) {
            p = pending;
            pending = null;
        }
        if (p != null && p.future != null) {
            JSONObject res = new JSONObject();
            try { res.put("ok", true).put("granted", granted); } catch (Exception ignore) {}
            p.future.complete(res);
        }
    }

    private JSONObject recordStart() {
        if (recActive) return err("正在录音中，请先停止当前录音");
        if (!ensureMicPermission()) return err("未授予麦克风权限，无法录音；请在系统设置中允许本应用使用麦克风");
        return startRecorder();
    }

    private synchronized JSONObject startRecorder() {
        if (recActive) return err("正在录音中，请先停止当前录音");
        try {
            File dir = new File(activity.getCacheDir(), "rec");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "kp_" + System.currentTimeMillis() + ".m4a");
            MediaRecorder mr = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) ? new MediaRecorder(activity) : new MediaRecorder();
            mr.setAudioSource(MediaRecorder.AudioSource.MIC);
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            mr.setAudioSamplingRate(44100);
            mr.setAudioChannels(1);
            mr.setOutputFile(f.getAbsolutePath());
            mr.prepare();
            mr.start();
            recorder = mr; recPath = f.getAbsolutePath(); recStartedAt = System.currentTimeMillis(); recActive = true;
            JSONObject r = new JSONObject();
            r.put("ok", true).put("startedAt", recStartedAt);
            return r;
        } catch (Exception e) {
            try { if (recorder != null) recorder.release(); } catch (Exception ignore) {}
            recorder = null; recActive = false; recPath = "";
            return err("无法开始录音：" + (e.getMessage() == null ? String.valueOf(e) : e.getMessage()));
        }
    }

    private synchronized JSONObject recordStop(JSONObject args) {
        boolean discard = args != null && args.optBoolean("discard", false);
        if (!recActive || recorder == null) return err("当前没有正在进行的录音");
        boolean stopped = false;
        try { recorder.stop(); stopped = true; } catch (Exception e) { stopped = false; }
        try { recorder.release(); } catch (Exception ignore) {}
        recorder = null; recActive = false;
        long dur = Math.max(1L, System.currentTimeMillis() - recStartedAt);
        String path = recPath; recPath = "";
        File f = new File(path);
        if (!stopped) {
            try { f.delete(); } catch (Exception ignore) {}
            return err("录音时间太短或录音失败，请重试");
        }
        if (!f.exists() || f.length() == 0) {
            try { f.delete(); } catch (Exception ignore) {}
            return err("录音文件为空，请重试");
        }
        byte[] data;
        try { data = readFileBytes(f); } catch (Exception e) { data = null; }
        try { f.delete(); } catch (Exception ignore) {}
        if (discard) {
            JSONObject r = new JSONObject();
            try { r.put("ok", true).put("discarded", true); } catch (Exception ignore) {}
            return r;
        }
        if (data == null || data.length == 0) return err("读取录音文件失败");
        try {
            JSONObject audio = new JSONObject();
            audio.put("mime", "audio/mp4");
            audio.put("size", data.length);
            audio.put("durMs", dur);
            audio.put("name", "关键点语音_" + System.currentTimeMillis() + ".m4a");
            audio.put("dataUrl", "data:audio/mp4;base64," + Base64.encodeToString(data, Base64.NO_WRAP));
            JSONObject r = new JSONObject();
            r.put("ok", true).put("audio", audio);
            return r;
        } catch (Exception e) {
            return err("录音处理失败：" + e.getMessage());
        }
    }

    private static byte[] readFileBytes(File f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) bo.write(buf, 0, n);
            return bo.toByteArray();
        }
    }

    private JSONObject speechToText(JSONObject args) {
        String lang = args != null ? args.optString("language", "zh-CN") : "zh-CN";
        if (lang == null || lang.trim().isEmpty()) lang = "zh-CN";
        Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
        it.putExtra(RecognizerIntent.EXTRA_PROMPT, "请说出现场勘验关键点");
        it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        try {
            if (it.resolveActivity(activity.getPackageManager()) == null) {
                return err("当前手机没有可用的系统语音识别服务，请改用文字输入或录音");
            }
        } catch (Exception ignore) {}
        CompletableFuture<JSONObject> fut = begin("speech");
        launch(it, REQ_SPEECH);
        return waitFuture(fut);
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

    private static byte[] readUri(InputStream is, int max, String overMsg) throws Exception {
        if (is == null) return new byte[0];
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) {
                bo.write(buf, 0, n);
                if (bo.size() > max) throw new Exception(overMsg == null ? "文件超过大小限制" : overMsg);
            }
            return bo.toByteArray();
        } finally {
            try { is.close(); } catch (Exception ignore) {}
        }
    }

    private static byte[] readUri(InputStream is, int max) throws Exception {
        return readUri(is, max, "文件超过 64MB 限制");
    }

    private byte[] readUri(Uri uri, int max) throws Exception {
        return readUri(activity.getContentResolver().openInputStream(uri), max);
    }

    private byte[] readUri(Uri uri, int max, String overMsg) throws Exception {
        return readUri(activity.getContentResolver().openInputStream(uri), max, overMsg);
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

    private static String videoExtForName(String name) {
        String s = (name == null ? "" : name).toLowerCase(Locale.ROOT);
        for (String e : new String[]{".mp4", ".mov", ".webm", ".3gp", ".mkv"}) {
            if (s.endsWith(e)) return e;
        }
        return "";
    }

    private static String videoExtForMime(String mime) {
        String m = (mime == null ? "" : mime).toLowerCase(Locale.ROOT).trim();
        if (m.equals("video/mp4")) return ".mp4";
        if (m.equals("video/quicktime")) return ".mov";
        if (m.equals("video/webm")) return ".webm";
        if (m.equals("video/3gpp")) return ".3gp";
        if (m.equals("video/x-matroska")) return ".mkv";
        return "";
    }

    private static String videoMimeForExt(String ext) {
        if (".mov".equals(ext)) return "video/quicktime";
        if (".webm".equals(ext)) return "video/webm";
        if (".3gp".equals(ext)) return "video/3gpp";
        if (".mkv".equals(ext)) return "video/x-matroska";
        return "video/mp4";
    }

    /** 把相机 / 相册选到的视频文件转成 appMeta.mobile.videos 条目（dataUrl 内嵌，≤20MB）。 */
    private JSONObject makeVideoFromFile(File f, String name, String mime) throws Exception {
        if (f == null || !f.exists()) throw new Exception("视频文件不存在");
        long size = f.length();
        if (size <= 0) throw new Exception("视频文件为空");
        if (size > MAX_VIDEO_BYTES) throw new Exception("视频超过 20MB 上限，请缩短时长或重选较小的视频");
        byte[] data = new byte[(int) size];
        try (FileInputStream fi = new FileInputStream(f)) {
            int off = 0;
            while (off < data.length) {
                int n = fi.read(data, off, data.length - off);
                if (n < 0) break;
                off += n;
            }
            if (off < data.length) throw new Exception("视频读取不完整");
        }
        long durMs = 0;
        int width = 0, height = 0;
        String thumbB64 = "";
        try {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(f.getAbsolutePath());
                String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (d != null) { try { durMs = Long.parseLong(d.trim()); } catch (Exception ignore) {} }
                String w = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);
                String h = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);
                String rot = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);
                try { width = Integer.parseInt(w); } catch (Exception ignore) {}
                try { height = Integer.parseInt(h); } catch (Exception ignore) {}
                if (rot != null && (rot.trim().equals("90") || rot.trim().equals("270"))) { int t = width; width = height; height = t; }
                Bitmap fr = null;
                try { fr = mmr.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC); } catch (Exception ignore) {}
                if (fr != null) {
                    int fw = fr.getWidth(), fh = fr.getHeight();
                    if (fw > 0 && fh > 0) {
                        float sc = Math.min(1f, 320f / Math.max(fw, fh));
                        int tw = Math.max(1, Math.round(fw * sc)), th = Math.max(1, Math.round(fh * sc));
                        Bitmap tb = (sc < 1f) ? Bitmap.createScaledBitmap(fr, tw, th, true) : fr;
                        ByteArrayOutputStream tbo = new ByteArrayOutputStream();
                        tb.compress(Bitmap.CompressFormat.JPEG, 70, tbo);
                        if (tb != fr) tb.recycle();
                        thumbB64 = Base64.encodeToString(tbo.toByteArray(), Base64.NO_WRAP);
                    }
                    fr.recycle();
                }
            } finally {
                try { mmr.release(); } catch (Exception ignore) {}
            }
        } catch (Exception ignore) {}
        JSONObject vd = new JSONObject();
        vd.put("id", ProjectModel.newId("vd"));
        vd.put("name", name);
        vd.put("mime", mime);
        vd.put("size", data.length);
        vd.put("durMs", durMs);
        vd.put("width", width);
        vd.put("height", height);
        vd.put("addedAt", System.currentTimeMillis());
        vd.put("caption", "");
        vd.put("dataUrl", "data:" + mime + ";base64," + Base64.encodeToString(data, Base64.NO_WRAP));
        if (!thumbB64.isEmpty()) vd.put("thumb", "data:image/jpeg;base64," + thumbB64);
        return vd;
    }

    /* ============================== 相机拍摄方位（指南针） ============================== */

    /** 调起系统相机前开始监听方向传感器；返回相机结果时读取（无需任何权限）。 */
    private void startAzimuthTracking() {
        stopAzimuthTracking();
        camHeading = Float.NaN;
        camTiltZ = 0f;
        azHasAccel = false;
        azHasMag = false;
        try {
            if (sensorMgr == null) sensorMgr = (SensorManager) activity.getSystemService(Context.SENSOR_SERVICE);
            if (sensorMgr == null) return;
            final Sensor rot = sensorMgr.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            azListener = new SensorEventListener() {
                @Override
                public void onSensorChanged(SensorEvent ev) {
                    try {
                        if (rot != null) {
                            float[] rm = new float[9];
                            SensorManager.getRotationMatrixFromVector(rm, ev.values);
                            updateCameraDir(rm);
                        } else {
                            if (ev.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
                                System.arraycopy(ev.values, 0, azAccel, 0, 3);
                                azHasAccel = true;
                            } else if (ev.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
                                System.arraycopy(ev.values, 0, azMag, 0, 3);
                                azHasMag = true;
                            }
                            if (azHasAccel && azHasMag) {
                                float[] rm = new float[9];
                                if (SensorManager.getRotationMatrix(rm, null, azAccel, azMag)) updateCameraDir(rm);
                            }
                        }
                    } catch (Exception ignore) {}
                }
                @Override
                public void onAccuracyChanged(Sensor sensor, int accuracy) {}
            };
            if (rot != null) {
                sensorMgr.registerListener(azListener, rot, SensorManager.SENSOR_DELAY_GAME);
            } else {
                Sensor acc = sensorMgr.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
                Sensor mag = sensorMgr.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
                if (acc != null && mag != null) {
                    sensorMgr.registerListener(azListener, acc, SensorManager.SENSOR_DELAY_GAME);
                    sensorMgr.registerListener(azListener, mag, SensorManager.SENSOR_DELAY_GAME);
                } else {
                    azListener = null;
                }
            }
        } catch (Exception ignore) {}
    }

    private void stopAzimuthTracking() {
        try {
            if (sensorMgr != null && azListener != null) sensorMgr.unregisterListener(azListener);
        } catch (Exception ignore) {}
        azListener = null;
    }

    /** 由旋转矩阵求手机水平朝向（CompassMath：相机 -Z 轴水平投影；近垂直俯仰时用手机顶部 +Y 轴朝向）。 */
    private void updateCameraDir(float[] rm) {
        float[] hd = CompassMath.headingFromMatrix(rm);
        camHeading = hd[0];
        camTiltZ = hd[1];
    }

    /** 方位角 → 电脑端素材库「拍摄方向」同款文案；无法判断时返回 null。 */
    private static String directionFromCamera(float heading, float tiltZ) {
        return CompassMath.directionFromHeading(heading);
    }

    /** 照片页「方向预览」：采样当前手机朝向，返回 direction（与素材库同款 10 选项）与 azimuth。 */
    private JSONObject compassNow() {
        float[] r = sampleDirectionOnce(600);
        if (r == null) return err("当前设备没有可用的方向传感器，请拍照后手动选择拍摄方位");
        JSONObject o = new JSONObject();
        try {
            String dir = directionFromCamera(r[0], r[1]);
            o.put("ok", true);
            o.put("direction", dir == null ? "" : dir);
            if (!Float.isNaN(r[0])) o.put("azimuth", Math.round(r[0]) % 360);
        } catch (Exception ignore) {}
        return o;
    }

    /**
     * 独立采样一次当前朝向：返回 {heading(0..360 或 NaN), tiltZ}；
     * 没有方向传感器或在 timeoutMs 内没有读数时返回 null。可在任意后台线程调用。
     */
    private float[] sampleDirectionOnce(long timeoutMs) {
        try {
            SensorManager mgr = (SensorManager) activity.getSystemService(Context.SENSOR_SERVICE);
            if (mgr == null) return null;
            Sensor rot = mgr.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            Sensor acc = rot == null ? mgr.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) : null;
            Sensor mag = rot == null ? mgr.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) : null;
            if (rot == null && (acc == null || mag == null)) return null;
            final boolean useRot = rot != null;
            final Object lock = new Object();
            final float[] out = {Float.NaN, 0f};
            final boolean[] got = {false};
            final float[] aVals = new float[3];
            final float[] mVals = new float[3];
            final boolean[] has = {false, false};
            SensorEventListener l = new SensorEventListener() {
                @Override
                public void onSensorChanged(SensorEvent ev) {
                    try {
                        float[] rm = new float[9];
                        if (useRot) {
                            SensorManager.getRotationMatrixFromVector(rm, ev.values);
                        } else {
                            if (ev.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
                                System.arraycopy(ev.values, 0, aVals, 0, 3); has[0] = true;
                            } else if (ev.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
                                System.arraycopy(ev.values, 0, mVals, 0, 3); has[1] = true;
                            }
                            if (!(has[0] && has[1]) || !SensorManager.getRotationMatrix(rm, null, aVals, mVals)) return;
                        }
                        float[] hd = CompassMath.headingFromMatrix(rm);
                        out[0] = hd[0];
                        out[1] = hd[1];
                        synchronized (lock) { got[0] = true; lock.notifyAll(); }
                    } catch (Exception ignore) {}
                }
                @Override
                public void onAccuracyChanged(Sensor sensor, int accuracy) {}
            };
            if (useRot) {
                mgr.registerListener(l, rot, SensorManager.SENSOR_DELAY_GAME);
            } else {
                mgr.registerListener(l, acc, SensorManager.SENSOR_DELAY_GAME);
                mgr.registerListener(l, mag, SensorManager.SENSOR_DELAY_GAME);
            }
            try {
                long deadline = System.currentTimeMillis() + Math.max(100L, timeoutMs);
                synchronized (lock) {
                    while (!got[0]) {
                        long rem = deadline - System.currentTimeMillis();
                        if (rem <= 0) break;
                        lock.wait(rem);
                    }
                    if (got[0]) {
                        long extraEnd = System.currentTimeMillis() + Math.min(120L, Math.max(0L, deadline - System.currentTimeMillis()));
                        while (System.currentTimeMillis() < extraEnd) {
                            long r2 = extraEnd - System.currentTimeMillis();
                            if (r2 > 0) lock.wait(r2);
                        }
                    }
                }
            } catch (InterruptedException ie) {
                try { Thread.currentThread().interrupt(); } catch (Exception ignore) {}
            } finally {
                try { mgr.unregisterListener(l); } catch (Exception ignore) {}
            }
            if (!got[0]) return null;
            synchronized (lock) { return new float[]{out[0], out[1]}; }
        } catch (Exception e) {
            return null;
        }
    }

    /* ============================== 写入手机相册 ============================== */

    private boolean hasLegacyStoragePermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return true;
        try {
            return ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return false;
        }
    }

    /** Android 9 及以下申请存储权限（仅用于把拍照原始照片另存到公共相册；拒绝不影响拍照）。 */
    private boolean ensureLegacyStoragePermission() {
        if (hasLegacyStoragePermission()) return true;
        try {
            CompletableFuture<JSONObject> fut = begin("permission");
            activity.runOnUiThread(() -> {
                try {
                    activity.requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE_PERM);
                } catch (Exception e) {
                    synchronized (AppApi.this) {
                        if (pending != null && pending.future == fut) pending = null;
                    }
                    fut.complete(err("无法申请存储权限：" + e.getMessage()));
                }
            });
            JSONObject r = waitFuture(fut);
            return r != null && r.optBoolean("granted", false);
        } catch (Exception e) {
            return false;
        }
    }

    private static String galleryPhotoName(long ms) {
        try { return "现场照片_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.getDefault()).format(new Date(ms)) + ".jpg"; }
        catch (Exception e) { return "现场照片_" + ms + ".jpg"; }
    }

    private static void copyFileToStream(File src, OutputStream os) throws Exception {
        try (FileInputStream in = new FileInputStream(src)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) os.write(buf, 0, n);
        }
    }

    /** 把拍摄的原始照片另存到手机相册「特控火调勘查通」：Android 10+ 走 MediaStore（无需权限），旧系统写公共 Pictures 并扫描。 */
    private boolean saveFileToGallery(File src, String displayName, long takenAt) {
        if (src == null || !src.exists() || src.length() == 0) return false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, displayName);
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/特控火调勘查通");
                cv.put(MediaStore.Images.Media.DATE_TAKEN, takenAt);
                cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                Uri uri = activity.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return false;
                OutputStream os = null;
                try {
                    os = activity.getContentResolver().openOutputStream(uri);
                    if (os == null) throw new IOException("无法写入相册");
                    copyFileToStream(src, os);
                    os.flush();
                } catch (Exception e) {
                    try { activity.getContentResolver().delete(uri, null, null); } catch (Exception ignore) {}
                    return false;
                } finally {
                    try { if (os != null) os.close(); } catch (Exception ignore) {}
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Images.Media.IS_PENDING, 0);
                try { activity.getContentResolver().update(uri, done, null, null); } catch (Exception ignore) {}
                return true;
            }
            if (!hasLegacyStoragePermission()) return false;
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "特控火调勘查通");
            if (!dir.exists() && !dir.mkdirs()) return false;
            File dst = new File(dir, displayName);
            try (FileOutputStream fo = new FileOutputStream(dst)) {
                copyFileToStream(src, fo);
                fo.flush();
            }
            try { MediaScannerConnection.scanFile(activity, new String[]{dst.getAbsolutePath()}, new String[]{"image/jpeg"}, null); } catch (Exception ignore) {}
            return true;
        } catch (Exception e) {
            return false;
        }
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
