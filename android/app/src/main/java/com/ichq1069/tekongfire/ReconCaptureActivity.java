package com.ichq1069.tekongfire;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Camera;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.MediaRecorder;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.Gravity;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileWriter;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * 3D 采集（MVP）：前置预览 + MediaRecorder 录制视频 + 实时 IMU（加速度计/陀螺仪）采样 + 相机内参 + 标尺，
 * 结束后打包标准 .tkcap 采集包（capture.json / video/main.mp4 / sensor/*.csv / camera/intrinsics.json /
 * markers/scale.json / SHA256SUMS.txt）。
 */
public class ReconCaptureActivity extends Activity implements SurfaceHolder.Callback {
    private static final int REQ_CAM = 3001;
    private static final long MAX_DURATION_MS = 180000L;
    private static final long MIN_DURATION_MS = 800L;
    private static final String[] WIZ_NAMES = {"起点定位", "左墙 / 左侧", "正前方（含门窗）", "右墙 / 右侧", "地面与脚下", "桌面与物品", "回到起点对齐"};
    private static final String[] WIZ_TIPS = {
        "站在房间入口或一角，手机保持水平，缓慢左右扫一下开始记录（约 3 秒）",
        "面向左侧墙面，从一端缓慢平移到另一端，保持相邻画面重叠（约 7 秒）",
        "正对前方墙面，缓慢从左到右扫过门窗、柜子等有纹理的位置（约 7 秒）",
        "转向右侧墙面，同样慢速平稳扫过，不要长时间只拍白墙（约 7 秒）",
        "手机向下倾斜，慢速扫过地面 / 脚下区域（约 6 秒）",
        "对准桌面、设备、物品等有纹理的位置，环绕慢拍（约 8 秒）",
        "回到起点方向，对准初始位置补拍 2–3 秒，形成闭环（约 4 秒）"};
    private static final int[] WIZ_MIN_DUR = {3000, 7000, 7000, 7000, 6000, 8000, 4000};
    private static final int[] WIZ_MIN_ROT = {15, 60, 60, 60, 50, 60, 20};
    private boolean wizardOn = true;
    private int wizStep = 0;
    private long wizStepStartMono = 0L;
    private double wizRotDeg = 0.0, wizLastGyroT = 0.0;
    private final long[] wizStepStart = new long[16];
    private final long[] wizStepEnd = new long[16];
    private final double[] wizStepRot = new double[16];
    private final boolean[] wizStepDone = new boolean[16];
    private Handler wizHandler = null;
    private Runnable wizTick = null;

    private SurfaceView surfaceView;
    private SurfaceHolder holder;
    private Camera camera;
    private MediaRecorder recorder;
    private SensorManager sensorMgr;
    private Sensor accelSensor, gyroSensor;
    private boolean sensorsOn = false;
    private final List<Long> accelT = new ArrayList<>(), gyroT = new ArrayList<>();
    private final List<float[]> accelV = new ArrayList<>(), gyroV = new ArrayList<>();
    private final SensorEventListener imuListener = new SensorEventListener() {
        @Override public void onSensorChanged(SensorEvent ev) {
            int type = ev.sensor.getType();
            float[] v = new float[]{ev.values[0], ev.values[1], ev.values[2]};
            if (type == Sensor.TYPE_ACCELEROMETER) { accelT.add(ev.timestamp); accelV.add(v); }
            else if (type == Sensor.TYPE_GYROSCOPE) {
                gyroT.add(ev.timestamp); gyroV.add(v);
                if (wizardOn && recording) {
                    if (wizLastGyroT > 0) {
                        double dt = (ev.timestamp - wizLastGyroT) / 1e9;
                        if (dt > 0 && dt < 0.5) {
                            double w = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
                            wizRotDeg += Math.toDegrees(w * dt);
                        }
                    }
                    wizLastGyroT = ev.timestamp;
                }
            }
        }
        @Override public void onAccuracyChanged(Sensor s, int a) {}
    };

    private boolean recording = false;
    private String captureId = "";
    private long recStartMono = 0L, recStartUtc = 0L;
    private int videoW = 1280, videoH = 720;
    private double scaleLengthMm = 0.0;
    private String sceneName = "", operator = "", notes = "", projectName = "", projectId = "";
    private TextView statusView;
    private Button recBtn;
    private boolean previewReady = false;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            Intent in = getIntent();
            sceneName = in.getStringExtra("sceneName") == null ? "" : in.getStringExtra("sceneName");
            operator = in.getStringExtra("operator") == null ? "" : in.getStringExtra("operator");
            notes = in.getStringExtra("notes") == null ? "" : in.getStringExtra("notes");
            projectName = in.getStringExtra("projectName") == null ? "" : in.getStringExtra("projectName");
            projectId = in.getStringExtra("projectId") == null ? "" : in.getStringExtra("projectId");
            scaleLengthMm = in.getDoubleExtra("scaleLengthMm", 0.0);
            wizardOn = in.getBooleanExtra("wizard", true);
        } catch (Exception ignore) {}
        SimpleDateFormat idf = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA);
        captureId = "3d-" + idf.format(new Date());

        FrameLayout root = new FrameLayout(this);
        surfaceView = new SurfaceView(this);
        root.addView(surfaceView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        holder = surfaceView.getHolder();
        holder.addCallback(this);

        LinearLayout top = new LinearLayout(this); top.setOrientation(LinearLayout.VERTICAL);
        top.setPadding(dp(12), dp(28), dp(12), dp(8));
        statusView = new TextView(this);
        statusView.setTextColor(Color.WHITE); statusView.setTextSize(14f);
        statusView.setBackgroundColor(Color.argb(140, 0, 0, 0));
        statusView.setPadding(dp(8), dp(6), dp(8), dp(6));
        statusView.setText("3D 采集：慢速平稳移动、走闭合回路并保持画面重叠；先摆好标尺再录制。");
        top.addView(statusView);
        FrameLayout.LayoutParams tlp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        root.addView(top, tlp);

        LinearLayout bottom = new LinearLayout(this); bottom.setOrientation(LinearLayout.HORIZONTAL);
        bottom.setPadding(dp(10), dp(8), dp(10), dp(18)); bottom.setGravity(Gravity.CENTER);
        recBtn = new Button(this); recBtn.setText("开始录制"); recBtn.setEnabled(false);
        recBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { onRecClicked(); } });
        Button cancelBtn = new Button(this); cancelBtn.setText("取消");
        cancelBtn.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { if (recording) abortRecording(); setResult(RESULT_CANCELED); finish(); } });
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        bottom.addView(recBtn, blp);
        LinearLayout.LayoutParams blp2 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        bottom.addView(cancelBtn, blp2);
        FrameLayout.LayoutParams bl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        root.addView(bottom, bl);
        setContentView(root);

        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
        }
    }

    private int dp(int v) { return Math.round(getResources().getDisplayMetrics().density * v); }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] grant) {
        super.onRequestPermissionsResult(code, perms, grant);
        if (code == REQ_CAM) {
            if (grant != null && grant.length > 0 && grant[0] == PackageManager.PERMISSION_GRANTED) {
                if (previewReady) openCamera();
            } else {
                Toast.makeText(this, "未授予相机权限，无法进行 3D 采集", Toast.LENGTH_LONG).show();
                setResult(RESULT_CANCELED); finish();
            }
        }
    }

    @Override public void surfaceCreated(SurfaceHolder h) {
        previewReady = true;
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera();
    }
    @Override public void surfaceChanged(SurfaceHolder h, int f, int w, int ht) {}
    @Override public void surfaceDestroyed(SurfaceHolder h) { releaseCamera(); }

    private synchronized void openCamera() {
        if (camera != null) return;
        try {
            camera = Camera.open();
            Camera.Parameters p = camera.getParameters();
            List<Camera.Size> vids = p.getSupportedVideoSizes();
            int[] want = new int[]{1280, 720};
            boolean set = false;
            if (vids != null) {
                for (Camera.Size s : vids) { if (s.width == want[0] && s.height == want[1]) { videoW = s.width; videoH = s.height; set = true; break; } }
                if (!set) {
                    Camera.Size best = null;
                    for (Camera.Size s : vids) { if (s.width <= 1920 && (best == null || Math.abs(s.width - 1280) < Math.abs(best.width - 1280))) best = s; }
                    if (best != null) { videoW = best.width; videoH = best.height; set = true; }
                }
            }
            if (!set) {
                List<Camera.Size> prev = p.getSupportedPreviewSizes();
                if (prev != null && !prev.isEmpty()) { videoW = prev.get(0).width; videoH = prev.get(0).height; }
            }
            try {
                List<Camera.Size> prevs = p.getSupportedPreviewSizes();
                Camera.Size pp = null;
                if (prevs != null) for (Camera.Size s : prevs) { if (s.width == videoW && s.height == videoH) { pp = s; break; } }
                if (pp != null) p.setPreviewSize(pp.width, pp.height);
            } catch (Exception ignore) {}
            try { p.setRecordingHint(true); } catch (Exception ignore) {}
            try {
                List<String> fm = p.getSupportedFocusModes();
                if (fm != null && fm.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO)) p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
            } catch (Exception ignore) {}
            camera.setParameters(p);
            camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(holder);
            camera.startPreview();
            recBtn.setEnabled(true);
            statusView.setText("预览就绪（" + videoW + "×" + videoH + "）。慢速平稳移动、走闭合回路并保持重叠；点「开始录制」。");
        } catch (Exception e) {
            Toast.makeText(this, "打开相机失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
            releaseCamera();
        }
    }

    private synchronized void releaseCamera() {
        try { if (recorder != null) { recorder.release(); recorder = null; } } catch (Exception ignore) {}
        try { if (camera != null) { camera.stopPreview(); camera.release(); camera = null; } } catch (Exception ignore) {}
        recording = false;
    }

    private void onRecClicked() {
        if (!recording) { startRecording(); return; }
        if (!wizardOn) { stopRecordingAndBuild(); return; }
        if (stepSatisfied()) advanceWizard();
    }

    private boolean stepSatisfied() {
        int i = Math.max(0, Math.min(wizStep, WIZ_NAMES.length - 1));
        long dur = (SystemClock.elapsedRealtimeNanos() - wizStepStartMono) / 1000000L;
        boolean gyroOk = (gyroSensor == null) || (wizRotDeg >= WIZ_MIN_ROT[i]);
        return dur >= WIZ_MIN_DUR[i] && gyroOk;
    }

    private void startWizardTick() {
        stopWizardTick();
        wizHandler = new Handler(Looper.getMainLooper());
        wizTick = new Runnable() { @Override public void run() {
            if (!recording || !wizardOn) return;
            try { updateWizardUi(); } catch (Exception ignore) {}
            if (wizHandler != null) wizHandler.postDelayed(this, 250);
        } };
        wizHandler.postDelayed(wizTick, 250);
    }

    private void stopWizardTick() {
        try { if (wizHandler != null && wizTick != null) wizHandler.removeCallbacks(wizTick); } catch (Exception ignore) {}
        wizHandler = null; wizTick = null;
    }

    private void updateWizardUi() {
        if (!wizardOn || !recording) return;
        int i = Math.max(0, Math.min(wizStep, WIZ_NAMES.length - 1));
        int n = WIZ_NAMES.length;
        long dur = (SystemClock.elapsedRealtimeNanos() - wizStepStartMono) / 1000000L;
        boolean ok = stepSatisfied();
        String nl = String.valueOf((char) 10);
        String s = "第 " + (i + 1) + "/" + n + " 面：" + WIZ_NAMES[i] + nl + WIZ_TIPS[i] + nl + "已录 " + String.format(Locale.US, "%.1f", dur / 1000.0) + "s / 需 " + (WIZ_MIN_DUR[i] / 1000) + "s" + (gyroSensor == null ? "（无陀螺仪，按时间判定）" : ("；转动 " + Math.round(wizRotDeg) + "° / 需 " + WIZ_MIN_ROT[i] + "°")) + (ok ? (nl + "✅ 本面已完成，可进入下一面") : "");
        statusView.setText(s);
        recBtn.setEnabled(ok);
        recBtn.setText(i >= n - 1 ? "完成并生成 .tkcap" : "下一面 →");
    }

    private void advanceWizard() {
        int i = Math.max(0, Math.min(wizStep, WIZ_NAMES.length - 1));
        long now = SystemClock.elapsedRealtimeNanos();
        wizStepStart[i] = wizStepStartMono; wizStepEnd[i] = now; wizStepRot[i] = wizRotDeg; wizStepDone[i] = true;
        if (i >= WIZ_NAMES.length - 1) {
            stopWizardTick();
            stopRecordingAndBuild();
            return;
        }
        wizStep = i + 1;
        wizStepStartMono = SystemClock.elapsedRealtimeNanos(); wizRotDeg = 0.0; wizLastGyroT = 0.0;
        recBtn.setEnabled(false);
        updateWizardUi();
    }

    private void startRecording() {
        if (camera == null) { Toast.makeText(this, "相机未就绪", Toast.LENGTH_SHORT).show(); return; }
        try {
            File base = new File(getFilesDir(), "recon/" + captureId);
            File vdir = new File(base, "video");
            if (vdir.exists()) deleteRec(vdir);
            if (!vdir.mkdirs()) throw new IOException("无法创建采集目录");
            File out = new File(vdir, "main.mp4");
            accelT.clear(); gyroT.clear(); accelV.clear(); gyroV.clear();
            camera.unlock();
            MediaRecorder mr = new MediaRecorder();
            mr.setCamera(camera);
            mr.setVideoSource(MediaRecorder.VideoSource.CAMERA);
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mr.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            mr.setVideoSize(videoW, videoH);
            mr.setVideoFrameRate(30);
            mr.setVideoEncodingBitRate(5000000);
            mr.setOutputFile(out.getAbsolutePath());
            mr.setOrientationHint(90);
            mr.prepare();
            mr.start();
            recorder = mr;
            recording = true;
            recStartUtc = System.currentTimeMillis();
            recStartMono = SystemClock.elapsedRealtimeNanos();
            startSensors();
            if (wizardOn) {
                wizStep = 0; wizStepStartMono = SystemClock.elapsedRealtimeNanos(); wizRotDeg = 0.0; wizLastGyroT = 0.0;
                for (int i = 0; i < WIZ_NAMES.length; i++) { wizStepStart[i] = 0L; wizStepEnd[i] = 0L; wizStepRot[i] = 0.0; wizStepDone[i] = false; }
                recBtn.setEnabled(false);
                startWizardTick();
                updateWizardUi();
            } else {
                recBtn.setText("停止并生成 .tkcap");
                statusView.setText("正在录制… 慢速移动并保持画面重叠（最长约 3 分钟）");
            }
        } catch (Exception e) {
            recording = false;
            try { if (recorder != null) { recorder.release(); recorder = null; } } catch (Exception ignore) {}
            try { camera.lock(); } catch (Exception ignore) {}
            stopSensors();
            Toast.makeText(this, "开始录制失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void startSensors() {
        try {
            if (sensorMgr == null) sensorMgr = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
            if (sensorMgr == null || sensorsOn) return;
            accelSensor = sensorMgr.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            gyroSensor = sensorMgr.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            int rate = SensorManager.SENSOR_DELAY_GAME;
            if (accelSensor != null) sensorMgr.registerListener(imuListener, accelSensor, rate);
            if (gyroSensor != null) sensorMgr.registerListener(imuListener, gyroSensor, rate);
            sensorsOn = true;
        } catch (Exception ignore) {}
    }

    private void stopSensors() {
        try { if (sensorMgr != null && sensorsOn) sensorMgr.unregisterListener(imuListener); } catch (Exception ignore) {}
        sensorsOn = false;
    }

    private void abortRecording() {
        stopWizardTick();
        stopSensors();
        try { if (recorder != null) { recorder.stop(); } } catch (Exception ignore) {}
        try { if (recorder != null) { recorder.release(); recorder = null; } } catch (Exception ignore) {}
        try { if (camera != null) camera.lock(); } catch (Exception ignore) {}
        recording = false;
    }

    private void stopRecordingAndBuild() {
        stopWizardTick();
        stopSensors();
        long durMs = Math.max(0L, (SystemClock.elapsedRealtimeNanos() - recStartMono) / 1000000L);
        try {
            if (recorder != null) { recorder.stop(); recorder.release(); recorder = null; }
            try { if (camera != null) camera.lock(); } catch (Exception ignore) {}
            recording = false;
            recBtn.setEnabled(false);
            recBtn.setText("正在生成 .tkcap…");
            if (durMs < MIN_DURATION_MS) throw new IOException("录制时间太短");
            buildCapture(durMs);
        } catch (Exception e) {
            recording = false;
            try { if (recorder != null) { recorder.release(); recorder = null; } } catch (Exception ignore) {}
            try { if (camera != null) camera.lock(); } catch (Exception ignore) {}
            Toast.makeText(this, "生成采集包失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()), Toast.LENGTH_LONG).show();
            recBtn.setEnabled(camera != null); recBtn.setText("开始录制");
        }
    }

    private static void deleteRec(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) { File[] cs = f.listFiles(); if (cs != null) for (File c : cs) deleteRec(c); }
        try { f.delete(); } catch (Exception ignore) {}
    }

    private static String sha256Hex(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (FileInputStream fi = new FileInputStream(f)) {
            byte[] buf = new byte[1024 * 1024]; int n;
            while ((n = fi.read(buf)) > 0) md.update(buf, 0, n);
        }
        byte[] d = md.digest(); StringBuilder sb = new StringBuilder();
        for (byte x : d) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    private static void sha256FileUpdate(MessageDigest md, File f) throws Exception {
        try (FileInputStream fi = new FileInputStream(f)) {
            byte[] buf = new byte[1024 * 1024]; int n;
            while ((n = fi.read(buf)) > 0) md.update(buf, 0, n);
        }
    }

    private JSONObject buildIntrinsics() {
        JSONObject o = new JSONObject();
        double fx = 0, fy = 0; String source = "estimate(fov60)";
        try {
            CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            String[] ids = cm.getCameraIdList();
            String chosen = null;
            for (String id : ids) {
                Integer facing = cm.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) { chosen = id; break; }
            }
            if (chosen == null && ids.length > 0) chosen = ids[0];
            if (chosen != null) {
                CameraCharacteristics ch = cm.getCameraCharacteristics(chosen);
                float[] fl = ch.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
                SizeF ps = ch.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
                if (fl != null && fl.length > 0 && ps != null && ps.getWidth() > 0 && ps.getHeight() > 0) {
                    fx = fl[0] / ps.getWidth() * videoW;
                    fy = fl[0] / ps.getHeight() * videoH;
                    source = "Camera2(LENS_INFO_AVAILABLE_FOCAL_LENGTHS/SENSOR_INFO_PHYSICAL_SIZE)";
                }
            }
        } catch (Exception ignore) {}
        if (!(fx > 0 && fy > 0)) { double f = videoW / 2.0 / Math.tan(Math.toRadians(30.0)); fx = f; fy = f; }
        try {
            o.put("width", videoW); o.put("height", videoH); o.put("fx", fx); o.put("fy", fy);
            o.put("cx", videoW / 2.0); o.put("cy", videoH / 2.0);
            o.put("distortionModel", "pinhole"); o.put("distortionCoeffs", new JSONArray().put(0).put(0).put(0).put(0).put(0));
            o.put("source", source); o.put("note", "未做镜头标定；畸变近似为 0，仅作示意级重建");
        } catch (Exception ignore) {}
        return o;
    }

    private void writeCsv(File f, List<Long> ts, List<float[]> vs) throws IOException {
        try (BufferedWriter w = new BufferedWriter(new FileWriter(f))) {
            w.write("t_ns,x,y,z\n");
            for (int i = 0; i < ts.size() && i < vs.size(); i++) {
                float[] v = vs.get(i);
                w.write(ts.get(i) + "," + v[0] + "," + v[1] + "," + v[2] + "\n");
            }
        }
    }

    private void buildCapture(long durMs) throws Exception {
        File base = new File(getFilesDir(), "recon/" + captureId);
        File video = new File(base, "video/main.mp4");
        if (!video.isFile() || video.length() == 0) throw new IOException("未生成视频");
        File sdir = new File(base, "sensor"); if (!sdir.mkdirs() && !sdir.isDirectory()) throw new IOException("无法创建 sensor 目录");
        File accelCsv = new File(sdir, "accel.csv"); File gyroCsv = new File(sdir, "gyro.csv");
        writeCsv(accelCsv, accelT, accelV); writeCsv(gyroCsv, gyroT, gyroV);
        File cdir = new File(base, "camera"); if (!cdir.mkdirs() && !cdir.isDirectory()) throw new IOException("无法创建 camera 目录");
        File intr = new File(cdir, "intrinsics.json");
        JSONObject intrObj = buildIntrinsics();
        try (FileOutputStream fo = new FileOutputStream(intr)) { fo.write(intrObj.toString(2).getBytes(StandardCharsets.UTF_8)); }
        File mdir = new File(base, "markers"); if (!mdir.mkdirs() && !mdir.isDirectory()) throw new IOException("无法创建 markers 目录");
        File scaleF = new File(mdir, "scale.json");
        JSONObject scaleObj = new JSONObject();
        boolean hasScale = scaleLengthMm > 0;
        scaleObj.put("enabled", hasScale); scaleObj.put("lengthMm", hasScale ? scaleLengthMm : 0);
        scaleObj.put("type", "known_length"); scaleObj.put("note", hasScale ? "用户输入的已知标尺长度" : "未提供标尺（仅示意）");
        try (FileOutputStream fo = new FileOutputStream(scaleF)) { fo.write(scaleObj.toString(2).getBytes(StandardCharsets.UTF_8)); }

        JSONObject cap = new JSONObject();
        cap.put("schemaVersion", 1); cap.put("captureId", captureId); cap.put("appVersion", ProjectModel.ANDROID_VERSION);
        cap.put("projectId", projectId); cap.put("projectName", projectName); cap.put("sceneName", sceneName); cap.put("operator", operator);
        cap.put("startedAt", isoTime(recStartUtc)); cap.put("durationMs", durMs);
        JSONObject v = new JSONObject();
        v.put("file", "video/main.mp4"); v.put("width", videoW); v.put("height", videoH); v.put("fps", 30); v.put("codec", "h264"); v.put("stabilization", "unknown");
        cap.put("video", v);
        long sampleSpan = gyroT.size() > 1 ? Math.max(1L, gyroT.get(gyroT.size() - 1) - gyroT.get(0)) : 0L;
        double rateHz = sampleSpan > 0 ? Math.round(gyroT.size() * 1e9 / sampleSpan) : 0;
        JSONObject imu = new JSONObject();
        imu.put("accelFile", "sensor/accel.csv"); imu.put("gyroFile", "sensor/gyro.csv"); imu.put("rateHz", rateHz); imu.put("accelSamples", accelT.size()); imu.put("gyroSamples", gyroT.size());
        cap.put("imu", imu);
        JSONObject cam = new JSONObject(); cam.put("intrinsicsFile", "camera/intrinsics.json"); cam.put("sensorsFile", "");
        cap.put("camera", cam);
        JSONObject sm = new JSONObject(); sm.put("enabled", hasScale); sm.put("lengthMm", hasScale ? scaleLengthMm : 0); sm.put("note", hasScale ? "已知长度标尺" : "");
        cap.put("scaleMarker", sm);
        JSONObject ck = new JSONObject(); ck.put("lensClean", true); ck.put("stabilizationOff", false); ck.put("lightOk", true); ck.put("slowMotion", false); ck.put("closedLoop", false);
        cap.put("checklist", ck);
        JSONObject tb = new JSONObject(); tb.put("monotonicClock", "elapsedRealtimeNanos"); tb.put("utcOffsetRecorded", true); tb.put("startUtcMs", recStartUtc); tb.put("startMonoNs", recStartMono);
        cap.put("timebase", tb);
        if (wizardOn) {
            JSONObject gd = new JSONObject();
            gd.put("wizard", "room_faces_v1");
            gd.put("totalSteps", WIZ_NAMES.length);
            JSONArray arr = new JSONArray();
            for (int i = 0; i < WIZ_NAMES.length; i++) {
                JSONObject st = new JSONObject();
                st.put("index", i + 1); st.put("name", WIZ_NAMES[i]);
                st.put("durationMs", Math.max(0L, wizStepEnd[i] - wizStepStart[i]));
                st.put("rotationDeg", Math.round(wizStepRot[i])); st.put("completed", wizStepDone[i]);
                arr.put(st);
            }
            gd.put("steps", arr);
            cap.put("guide", gd);
        }
        cap.put("notes", notes);
        File capFile = new File(base, "capture.json");
        String capText = cap.toString(2);
        try (FileOutputStream fo = new FileOutputStream(capFile)) { fo.write(capText.getBytes(StandardCharsets.UTF_8)); }

        String hCap = sha256Hex(capFile); String hVid = sha256Hex(video);
        String sums = hCap + "  capture.json\n" + hVid + "  video/main.mp4\n";
        File sumsFile = new File(base, "SHA256SUMS.txt");
        try (FileOutputStream fo = new FileOutputStream(sumsFile)) { fo.write(sums.getBytes(StandardCharsets.UTF_8)); }
        File tkcap = new File(base.getParentFile(), captureId + ".tkcap");
        if (tkcap.exists()) tkcap.delete();
        try (ZipOutputStream zos = new ZipOutputStream(new FileOutputStream(tkcap))) {
            addZip(zos, "capture.json", capFile);
            addZip(zos, "video/main.mp4", video);
            addZip(zos, "sensor/accel.csv", accelCsv);
            addZip(zos, "sensor/gyro.csv", gyroCsv);
            addZip(zos, "camera/intrinsics.json", intr);
            addZip(zos, "markers/scale.json", scaleF);
            addZip(zos, "SHA256SUMS.txt", sumsFile);
        }
        long tkSize = tkcap.length();
        deleteRec(base);

        JSONObject extra = new JSONObject();
        extra.put("captureId", captureId); extra.put("tkcapPath", tkcap.getAbsolutePath()); extra.put("size", tkSize);
        extra.put("durationMs", durMs); extra.put("videoW", videoW); extra.put("videoH", videoH);
        extra.put("accelSamples", accelT.size()); extra.put("gyroSamples", gyroT.size()); extra.put("imuRateHz", rateHz);
        extra.put("hasScale", hasScale); extra.put("scaleLengthMm", hasScale ? scaleLengthMm : 0);
        extra.put("captureJson", capText);
        Intent out = new Intent(); out.putExtra("summary", extra.toString());
        setResult(RESULT_OK, out);
        finish();
    }

    private static void addZip(ZipOutputStream zos, String name, File f) throws IOException {
        zos.putNextEntry(new ZipEntry(name));
        try (FileInputStream fi = new FileInputStream(f)) {
            byte[] buf = new byte[256 * 1024]; int n;
            while ((n = fi.read(buf)) > 0) zos.write(buf, 0, n);
        }
        zos.closeEntry();
    }

    private static String isoTime(long utcMs) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
            f.setTimeZone(TimeZone.getDefault());
            int offMin = TimeZone.getDefault().getOffset(utcMs) / 60000;
            char sign = offMin >= 0 ? '+' : '-';
            int a = Math.abs(offMin);
            return f.format(new Date(utcMs)) + String.format(Locale.US, "%c%02d:%02d", sign, a / 60, a % 60);
        } catch (Exception e) { return String.valueOf(utcMs); }
    }

    @Override protected void onPause() {
        super.onPause();
        if (recording) {
            try { stopSensors(); } catch (Exception ignore) {}
        }
    }

    @Override protected void onDestroy() {
        stopWizardTick();
        try { stopSensors(); } catch (Exception ignore) {}
        releaseCamera();
        super.onDestroy();
    }
}
