# 特控火调勘查通 · 安卓版 v1.8.0

与电脑端「特控火调勘查通」v3.1.x 同一局域网互通（协议兼容 PC 端 `lan_share.py`：HTTP 48765 / UDP 48766 / 版本乐观锁）。

## 功能

- **手机做笔录（v1.8.0 新增）**：项目页新增「笔录」标签，可在手机上新建 / 编辑 / 删除**询问笔录**与**勘验笔录**（字段与电脑端 v3.x `records` 完全一致）：询问笔录含办案单位、询问起止时间、地点、询问人 / 记录人单位、被询问人姓名 / 性别 / 年龄 / 出生日期 / 证件种类号码 / 户籍地 / 现住址（可与户籍地相同）/ 电话 / 是否人大代表、案件说明、权利义务告知 / 结尾确认语 / 签名页版式开关，以及可增删的问答列表（预置常见问答）；勘验笔录含办案单位、勘验起止时间、接警时间、地点、天气 / 气温 / 风向风力 / 见证人人数、参加勘验人员列表（姓名 / 单位 / 职务）、勘验情况导语与（一）环境勘验 /（二）初步勘验 /（三）细项勘验 /（四）专项勘验四段，并支持一键把「关键点要点」追加到细项勘验。笔录保存在项目 `records` 中，边输入边自动保存；随 `.fsp` 导出 / 微信分享 / 局域网导出与共享同步回传电脑端，电脑端「询问笔录 / 勘验笔录」页可直接继续编辑、套用模板并导出 Word / PDF；记录报告 HTML 新增「九、笔录清单」。
- **拍摄向导（v1.7.0 新增）**：3D 采集支持「按面逐步引导」向导（默认开启）：起点定位 → 左墙/左侧 → 正前方（含门窗） → 右墙/右侧 → 地面与脚下 → 桌面与物品 → 回到起点对齐，共 7 步；每一步显示指引文字、已录时长与陀螺仪累计转动角度，须同时达到该面最小时长与转动角度（如左墙 ≥ 7 秒且转动 ≥ 60°）才解锁「下一面 →」按钮，全部完成才可「完成并生成 .tkcap」；分步记录写入 capture.json 的 `guide`（wizard=room_faces_v1，steps[] 含时长/转角/完成标志）。
- **3D 采集（v1.6.0 MVP）**：项目页新增「3D采集」标签：填写场次 / 房间、比例标尺长度（mm，可留空）与备注，进入原生采集页（前置预览 + `MediaRecorder` 录制 1280×720 H.264 视频，最长约 3 分钟；录制期间用 `SensorManager` 采集加速度计 + 陀螺仪写入 CSV；从 `CameraCharacteristics` 读焦距/传感器尺寸估算相机内参；标尺长度写 `markers/scale.json`），结束后在手机上打包标准 `.tkcap`（根目录 `capture.json` + `video/main.mp4` + `sensor/accel.csv` / `gyro.csv` + `camera/intrinsics.json` + `markers/scale.json` + `SHA256SUMS.txt`），可「保存 .tkcap 到手机」再导入电脑端「3D复原」（轻量引擎：COLMAP 位姿 + 稠密 + Poisson 网格，示意级）。
- **现场视频（v1.5.0 新增）**：项目页新增「视频」标签，可「拍摄视频」（系统相机录像，时长上限约 30 秒）或「从相册选择视频」（mp4 / mov / webm / 3gp / mkv），单条 ≤ 20MB，保存在项目 `appMeta.mobile.videos`（字段与电脑端解析对齐：`id/name/mime/size/durMs/width/height/addedAt/caption/dataUrl`，另存缩略图 `thumb` 仅供本机显示）；可播放预览、填写说明、删除。视频随 `.fsp` 与局域网共享回传电脑端后，自动写入素材库并同步到项目 `videos` 目录（电脑端「项目视频」），可直接用于电脑端 v3.3.4 的视频分析与声音分析（声音分析需要视频带音轨）；视频只保存在项目内，不写入手机相册。记录报告 HTML 附「现场视频」清单。
- **项目管理**：本地 SQLite 保存；新建、打开、重命名、删除；导入 / 导出 PC 兼容的 `.fsp` 项目文件。
- **现场记录**：项目基本信息（单位、地址、起火时间、勘查人）、现场备注、火灾时间线（与 PC 时间线格式一致，自动排序）、现场照片（拍照 / 相册，最长边 1600 JPEG 压缩，写入项目 `appMeta.mobile.photos`）。
- **方向判断修复（v1.4.1）**：原实现当手机倾斜超过约 46°（`|相机轴世界Z| > 0.72`）就判为「由上至下 / 由下至上」并隐藏水平方位，手持手机看屏时后摄常朝下 45–60°，导致预览恒为「由上至下」、左右转动无变化；新逻辑改用 `CompassMath` 由旋转矩阵水平投影计算 8 方位：立拿 / 前倾用相机 -Z 轴水平投影，手机平放 / 近乎俯拍时退用手机顶部 +Y 轴水平投影（转动手机方位连续变化），仅有极端姿态无法判断时才返回未知；不再自动给「由上至下 / 由下至上」（在照片下拉中手动选择）；旋转矢量传感器（陀螺仪 + 加速度计 + 地磁融合）采样频率提高到 `SENSOR_DELAY_GAME`，预览轮询 0.65 秒；新增 `CompassMath.java` 纯 Java 计算及 `ProtocolTest` 14 项矩阵断言（CI 运行）。
- **稳定与大项目修复 + 方向预览 + 相册保存（v1.4.0 新增）**：
  - **修复保存失败「Row too big to fit into CursorWindow」**：含多张照片的项目 JSON 超过 CursorWindow 单行约 2MB 上限；SQLite 读写改为元数据列不再带 `json` 的 `SELECT *`，项目 JSON 用 `length(json)` + `substr()` 分块（128K 字符/块）读取拼接（`get / list / sharedMeta / shareData / rename`），保存与读取大项目（数十张照片）不再报错。
  - **方向预览显示**：照片页顶部新增「当前方向：由东向西 约 270°」实时预览条（调用系统旋转矢量传感器：陀螺仪 + 加速度计 + 地磁融合，约 0.65 秒刷新，离开照片页 / 应用暂停自动停止）；拍照返回后自动打开照片预览弹窗，显示并预填自动识别的拍摄方位，可当场确认或修改；原生相机在前台期间传感器可能暂停更新导致方位滞后/为空的问题已修复——返回应用后重新采样 0.9 秒获取最新方位（失败时回退拍照前读数）。
  - **照片同时保存到手机相册**：拍照成功的原始照片（相机输出的全尺寸文件）另存到手机相册「Pictures/特控火调勘查通」：Android 10+ 走 MediaStore（无需权限），Android 7–9 申请 `WRITE_EXTERNAL_STORAGE`（`maxSdkVersion=28`，拒绝也不影响拍照）；添加照片的提示会注明「已存入手机相册」。
- **原生相机拍照 + 拍摄方位（v1.3.0 新增）**：「拍照」通过系统相机 Intent（`ACTION_IMAGE_CAPTURE`，FileProvider 输出）调用手机原生相机；按下快门时用系统旋转矢量传感器（`TYPE_ROTATION_VECTOR`，陀螺仪 + 加速度计 + 地磁融合；不可用时退回加速度 + 地磁）计算手机朝向，自动为照片写入 `direction`（与 PC 端素材库「拍摄方向」完全相同的 10 个选项：由东向西 / 由西向东 / 由南向北 / 由北向南 / 由东北向西南 / 由西南向东北 / 由西北向东南 / 由东南向西北 / 由上至下 / 由下至上）与 `azimuth`（水平方位角，0–359°）；水平方位自动识别，俯拍 / 仰拍需要的「由上至下 / 由下至上」在照片下拉中手动选择。照片缩略图左上角显示方位标签，点击照片可在「拍摄方位」下拉中手动改选（从相册选择的照片默认未设置，也可手动补选）；记录报告照片说明附带「拍摄方位：…」。PC 端导入含 `appMeta.mobile.photos` 的项目（.fsp 或局域网共享）时，会把照片按 `direction` / `caption` 自动载入素材库并显示拍摄方向。
- **现场草图制作（v1.1.0 新增）**：手机端手绘草图（网格画布、画笔 / 橡皮 / 文字标注、5 种颜色、细 / 中 / 粗、撤销 / 重做 / 清空、导出 PNG），矢量笔迹保存于 `appMeta.mobile.sketches`，可多张管理，回传电脑端后作为绘制平面图 / 方位图与写勘验笔录的参考；记录报告 HTML 自动附带草图图片。
- **现场勘验关键点记录（v1.1.0 新增）**：按类别（起火点 / 烟熏痕迹 / 燃烧痕迹 / 电气线路 / 门窗状态 / 物品位置 / 人员活动 / 其他）+ 位置 / 区域 + 描述记录现场关键事实；支持 **文字输入**、**录音**（原生 MediaRecorder，m4a/AAC，存入项目 `appMeta.mobile.keyPoints[].audio`，列表内可直接试听）与 **语音转文字**（调用手机系统语音识别，识别结果追加到描述中，缺失识别服务时提示改用文字或录音）。支持「生成笔录要点」一键整理为可粘贴到勘验笔录 / 绘图说明的文本，并导出 TXT。
- **图纸预览**：只读复用 PC 端 Canvas 渲染器（`core.js / op3d_icons.js / op3d_render.js / catalog.js / symbols.js / render.js`），在手机上查看平面图 / 方位图，并导出 PNG。
- **局域网对接 PC**：
  - 发现同一 Wi‑Fi 下开启「局域网共享」的电脑，列出其共享项目，导入到本机（生成带 `lanSource` 的副本）；
  - 修改后「上传更新到共享项目」，采用 `baseRev` 乐观锁，冲突返回 409 并提示重新导入，不覆盖他人修改；
  - 查看本机 / 远端共享改动记录；
  - 支持「手动添加设备」（IP 或 IP:端口），应对路由器禁止 UDP 广播。
- **导出给局域网**：
  - **共享项目到局域网**：手机作为 LAN 节点（HTTP 48765 + UDP 48766 信标），PC 端「局域网空间」可自动发现并「导入到本机」；
  - **生成局域网下载链接**：项目 `.fsp` / 记录报告 `.html` / 图纸 `.png` 通过手机临时 HTTP 服务提供下载（`/export/<token>/<文件名>`），同一 Wi‑Fi 的电脑浏览器打开即可下载；`http://<手机IP>:48765/` 为下载与共享项目首页。
- **导出到手机**：通过系统文件保存（SAF）保存 `.fsp` / `.html` 报告 / 图纸 `.png`。
- **分享到微信（v1.2.0 新增）**：导出页的 `.fsp` / 记录报告 `.html` / 图纸 `.png`、草图 PNG、关键点要点 TXT，生成后可直接调起微信（`ACTION_SEND` 指定 `com.tencent.mm` + FileProvider 缓存文件，接口 `shareFile`），发送给好友或群聊，无需先保存到手机再在微信里找文件；未安装微信或微信不接收该文件类型时自动回退系统分享面板。

## 不包含（请在电脑端完成）

平面图 / 方位图绘制编辑、火灾损失统计表编辑与折算、询问 / 勘验笔录排版与 Word/PDF 导出、视频分析（ONNX）与 3D 重建（由电脑端「3D复原」轻量引擎完成）。安卓端可预览图纸、查看统计摘要，并把时间线 / 照片 / 备注 / 现场草图 / 勘验关键点（含语音）等修改随项目回传电脑端，作为电脑端正式绘图与笔录的数据支撑。

## 目录

- `android/`：Gradle 工程（Java，minSdk 24，targetSdk 34）
  - `app/src/main/java/com/ichq1069/tekongfire/`：`MainActivity`、`AppApi`、`LocalApiServer`、`SqliteStore`、`LanShareService`、`ProjectModel`、`AppPrefs`
  - `app/src/main/assets/www/`：移动端 Web UI（`index.html`、`styles.css`、`app.js`、`viewer.html`，`js/` 为 PC 渲染器只读拷贝）
- `tools/jvmtest/ProtocolTest.java`：纯 Java 协议自测（HTTP 接口、乐观锁、导出下载、客户端发现/拉取/推送），CI 构建前执行。
- `.github/workflows/build-apk.yml`：GitHub Actions 构建 APK 并上传 artifact。

## 本地构建

需要 JDK 17 + Android SDK（compileSdk 34）。仓库已含 Gradle 配置（AGP 8.4.0，Gradle 8.7）：

```bash
gradle -p android :app:assembleRelease
# 产物：android/app/build/outputs/apk/release/app-release.apk（未配置 keystore 时回退 debug 签名，仅用于本地调试）
```

配置发布签名（环境变量）：`ANDROID_KEYSTORE_FILE`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。

### 签名密钥（统一固定）

自 **v1.2.0** 起，本仓库的所有构建统一使用同一把固定的发布签名密钥（PKCS12，别名 `tekongfire`，证书 SHA-256 `87d8bcec57efb2d562bc444dda8ee74e98f91c0211b89b35b34009fc0e3c6081`），因此 **v1.2.0 及以后版本可直接覆盖安装升级，无需卸载、数据保留**。

- GitHub Actions 通过仓库 Secrets 注入：`ANDROID_KEYSTORE_B64`（keystore 文件 base64）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；工作流构建后会打印 APK 签名证书 SHA-256 便于核对（应与上面的指纹一致）。
- keystore 文件与密码只保存在本地 `D:\AI\chaxun\.keys\`（仓库之外，不提交、不公开）；丢失后新版本将无法覆盖安装旧版本。
- 历史 v1.0.0、v1.1.0 是 CI 每次随机生成的 debug 签名（证书 SHA-256 分别 `4c735bff…` 与 `5847890a…`，彼此不同），**从 v1.0.0 / v1.1.0 升级到 v1.2.0 需先卸载旧版一次再安装**（卸载会清除本机数据库，请先导出 `.fsp` 或回传电脑端）。

## 局域网协议兼容清单（对应 PC `lan_share.py`）

| 接口 | 说明 |
|---|---|
| `GET /api/ping` | `{ok, app:"tekong-fire-investigate", version, peerId, peerName, port}` |
| `GET /api/shares` | 共享项目摘要列表（`id,name,projectName,rev,updatedAt,shareUpdatedAt,shareUpdatedBy,size`） |
| `GET /api/share/<id>` | 项目 JSON（`text`）与版本信息；未共享返回 404 |
| `GET /api/share/<id>/log` | 改动日志（`action,rev,ts,client_id,client_name,note`） |
| `POST /api/share/<id>/update` | `{text,baseRev,clientId,clientName,note}`；乐观锁冲突返回 409 |
| UDP 48766 广播 | `{app:"tekong-fire-investigate", v, peerId, peerName, port, shares}`，每 2 秒；12 秒无信标过期 |
| `GET /export/<token>/<文件名>` | 「导出给局域网」临时下载（本安卓版扩展，不影响 PC 兼容） |
| `GET /` | 局域网下载 / 共享项目说明页（本安卓版扩展） |

## 隐私

- 应用自身不连接互联网；Web UI 只访问 `127.0.0.1` 本机回环接口（随机 token 校验）。
- 局域网共享服务默认关闭；开启后仅在同一局域网监听 48765/48766，关闭即停止。
- 麦克风权限：仅在关键点录制的首次点击时由系统弹窗申请（`RECORD_AUDIO`）；录音文件保存在项目 JSON 内，随 `.fsp` / 局域网共享传递，不上传互联网。
- 语音转文字：调用手机已安装的系统语音识别服务（`RecognizerIntent`）；若设备没有可用识别服务，会提示改用文字输入或录音。
- 分享到微信：仅通过系统 `ACTION_SEND` 把您主动点击分享的单个导出文件临时写入应用缓存（`cache/share/`，下次分享前清理）并授予读取 URI 权限；不联网、不自动上传，是否发送完全由您在微信中决定。
- 拍摄方位：读取系统旋转矢量传感器（陀螺仪 + 加速度计 + 地磁融合；缺失时退回加速度 + 地磁）计算手机朝向，仅用于给本次拍摄的照片写入方位与方向预览，无需任何权限，不联网、不上传。
- 不包含任何硬编码密钥。
