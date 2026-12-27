package com.ichq1069.tekongfire;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

/** 应用设置（SharedPreferences）：局域网设备名、端口、开关。 */
public class AppPrefs {
    private final SharedPreferences sp;

    public AppPrefs(Context ctx) {
        sp = ctx.getApplicationContext().getSharedPreferences("tekong_fire_android", Context.MODE_PRIVATE);
    }

    public String peerId() {
        String v = sp.getString("peer_id", "");
        if (v == null || v.isEmpty()) {
            v = "peer_" + ProjectModel.randomHex(6);
            sp.edit().putString("peer_id", v).apply();
        }
        return v;
    }

    public String peerName() {
        String v = sp.getString("peer_name", "");
        if (v == null || v.trim().isEmpty()) v = defaultPeerName();
        return v;
    }

    public void setPeerName(String name) {
        String nm = name == null ? "" : name.trim();
        if (nm.length() > 40) nm = nm.substring(0, 40);
        if (!nm.isEmpty()) sp.edit().putString("peer_name", nm).apply();
    }

    private static String defaultPeerName() {
        String m = Build.MODEL == null ? "Android" : Build.MODEL.trim();
        if (m.isEmpty()) m = "Android";
        String n = "安卓-" + m;
        return n.length() > 40 ? n.substring(0, 40) : n;
    }

    public boolean lanEnabled() { return sp.getBoolean("lan_enabled", false); }

    public void setLanEnabled(boolean b) { sp.edit().putBoolean("lan_enabled", b).apply(); }

    public int lanPort() {
        int p = sp.getInt("lan_port", LanShareService.DEFAULT_PORT);
        return (p > 1024 && p < 65535) ? p : LanShareService.DEFAULT_PORT;
    }
}
