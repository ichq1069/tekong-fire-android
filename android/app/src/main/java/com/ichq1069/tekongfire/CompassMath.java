package com.ichq1069.tekongfire;

/**
 * 拍摄方位计算（纯 Java，无 Android 依赖，可在 JVM 自测）。
 *
 * 输入旋转矩阵 R（行优先，R * 设备坐标 = 世界坐标；世界 X 东、Y 北、Z 上；
 * 来自系统旋转矢量 TYPE_ROTATION_VECTOR / 加速度计 + 磁力计）。
 * 手机后置相机方向为设备 -Z 轴；手机接近平放（俯拍 / 仰拍）时，-Z 水平投影很小，
 * 改用手机顶部 +Y 轴的水平投影（即手持者面向的方向），保证转动手机时方位连续变化。
 */
public final class CompassMath {
    /** 与电脑端素材库「拍摄方向」完全一致的 8 个水平方位（按自北顺时针每 45°）。 */
    public static final String[] DIR8 = {
            "由南向北", "由西南向东北", "由西向东", "由西北向东南",
            "由北向南", "由东北向西南", "由东向西", "由东南向西北"
    };

    private CompassMath() {}

    /**
     * 由旋转矩阵求水平朝向。
     * 返回 {heading, camZ}：heading 为 0..360 自北顺时针（无法判断时 NaN）；
     * camZ 为相机轴的世界 Z 分量（-1 朝下、0 水平、+1 朝上），可作俯仰参考。
     */
    public static float[] headingFromMatrix(float[] rm) {
        if (rm == null || rm.length < 9) return new float[]{Float.NaN, 0f};
        float cx = -rm[2], cy = -rm[5];   // 相机 -Z 轴的世界 X/Y 分量
        float cz = -rm[8];                // 相机 -Z 轴的世界 Z 分量
        float hx, hy;
        if (cx * cx + cy * cy >= 0.0625f) {
            // 相机轴与垂直方向夹角 ≤ 75°：正常使用（立拿 / 前倾）用相机朝向
            hx = cx; hy = cy;
        } else {
            // 接近正下 / 正上：改用手机顶部 +Y 轴水平朝向（转动手机即改变方位）
            hx = rm[1]; hy = rm[4];
            if (hx * hx + hy * hy < 0.04f) return new float[]{Float.NaN, cz};
        }
        double deg = Math.toDegrees(Math.atan2(hx, hy));
        if (deg < 0) deg += 360.0;
        return new float[]{(float) deg, cz};
    }

    /** 水平方位角 → 8 方位文案（与电脑端素材库一致）；NaN 返回 null。 */
    public static String directionFromHeading(float heading) {
        if (Float.isNaN(heading)) return null;
        double h = ((heading % 360.0) + 360.0) % 360.0;
        int idx = (int) Math.floor((h + 22.5) / 45.0) % 8;
        return DIR8[idx];
    }

    /** 兼容旧签名：tiltZ 不再自动判为「由上至下 / 由下至上」（由用户在照片弹窗手动选择）。 */
    public static String directionFromCamera(float heading, float tiltZ) {
        return directionFromHeading(heading);
    }
}
