# Deep Space Tracking & Records · DSTR

Deep Space Tracking & Records（DSTR）是一个零运行成本的静态网站：把人类目前仍在工作的月球与深空探测器放在同一张可交互的星图上，回答三个问题——**它现在在哪、离我们多远、正在飞向哪里**。同时提供 2D 与 3D 轨道图。

> 位置来自 NASA/JPL-Caltech **JPL Horizons** 的公开星历，或明确标注的**近似轨道**（无当前公开星历的在役任务）；**不是实时遥测**，未来 30 天为预测。详见 [DATA.md](./DATA.md)。

## 截图

| 2D 太阳系全景（选中旅行者 1 号） | 3D 轨道场景 |
| --- | --- |
| ![2D 轨道图](docs/screenshot-2d.png) | ![3D 轨道图](docs/screenshot-3d.png) |

| 地月系（LRO） | 移动端 |
| --- | --- |
| ![地月系](docs/screenshot-earth-moon.png) | ![移动端](docs/screenshot-mobile.png) |

| 近似轨道任务（毅力号） | 3D 模型特写（韦布望远镜，仅近看时显示） |
| --- | --- |
| ![近似轨道任务](docs/screenshot-approx.png) | ![韦布望远镜 3D 模型特写](docs/screenshot-3d-model-closeup.png) |

| 3D 模型特写（欧罗巴快船） | 移动端 3D 模型特写（隐藏全部地图界面） |
| --- | --- |
| ![欧罗巴快船 3D 模型特写](docs/screenshot-3d-model-europa.png) | ![移动端 3D 模型特写](docs/screenshot-mobile-model.png) |

截图使用基线快照（2026-12-24T20:00Z）与固定的展示时刻（2026-12-25 12:00 北京时间）生成；线上数字会随每次星历刷新而变化。

## 亮点

- **2D / 3D 共用一套状态**：视图、时刻、选中探测器、目标类别、场景预设、距离比例、星球大小与行星系筛选都同步；可分享 URL 还原现场。
- **真实太阳系**：2D 俯视轨道图与 3D 场景的星球半径都由真实平均半径派生，太阳始终最大；默认视觉模式按平方根压缩并为内行星设置最小可读尺寸（太阳仍约为木星的 3 倍，内行星按真实大小顺序放大到可见），也可在视图选项切换到 1:1 真实大小（太阳约为木星的 10 倍、地球的 109 倍，小行星需放大查看），地月系则按真实半径比显示。两套视图都使用本地打包的行星纹理、受光球体、土星环、地球云层与地月系统，不再是色点；3D 行星在浏览器内由同一张反照率图实时派生法线起伏与地球海洋粗糙度，云图按亮度重建为白底透明层（避免黑底云图压暗地球），各 3D 视图共用同一物理主光强度与曝光，带受光方向的大气散射、正确的云层明暗与土星环行星阴影，太阳为带临边昏暗的自发光球体；探测器默认使用单色线描符号。太阳系视图另绘制 21 颗主要天然卫星（月球、火卫一/二、伽利略四卫星、土卫六等、天卫与海卫），轨道半径与周期取真实平均值、相位近似，视觉模式下按行星半径的平方根比例显示卫星轨道距离，放大到行星附近可见卫星与轨道。
- **联合行星系视图**：点击任意探测器直接进入它**当前实际所在**的行星系统并选中（朱诺号→木星系、MRO→火星系、LRO→地月系）；仍在地火/地木转移或日心轨道的探测器留在太阳系并选中。火星、木星、水星等行星系的 2D 轨道图与 3D 场景现在和地月系一样，同时绘制当前在系内的探测器、单色符号与快照窗口内相对行星的近期轨迹弧（短周期环行星探测器与朱诺号均由细采样局部轨迹平滑呈现，2D 在各自轨道平面内投影，不伪造窗口外的历史轨道）；点击星球本体仍进入该行星系，点击卫星放大，返回栏逐级返回。
- **选中表面任务自动切到 2D 全球图**：好奇号、毅力号、嫦娥三号、嫦娥四号、玉兔二号这 5 个表面资产按着陆点收录（4 个站点，含坐标、着陆日期与巡视器累计里程）；选中表面任务时 2D 直接显示该星球等距圆柱全球图与着陆点图钉，浮窗展示坐标、里程（带“截至”日期与来源）并可直接“进入地表”；改选轨道器回到轨道俯视图。地月系 2D 保持原有地月轨道视图，点“月面图”或选中月面任务再下钻月面图。不另做独立的行星着陆图页面。
- **好奇号 / 毅力号火星地表场景**：两辆火星车不再以模型形式漂在太空；进入全屏地表场景后以程序化火星地形、岩石、尘霾天空、长阴影与接地车体呈现盖尔/耶泽罗两种地表（明确标注为示意重建，非实景影像）。嫦娥三号、嫦娥四号、玉兔二号只显示全球图与浮窗，不伪造 3D 模型。
- **仅在近看特写显示的 3D 轨道探测器模型**：在 2D/3D 轨道概览中，所有探测器（包括已建模的 15 个任务）始终保持单色线描符号；13 个非表面任务选中后在后台按需预载 GLB，点击“近看 3D 模型”才进入独立特写并渲染 3D 模型（在行星系视图中选中系内轨道器同样可近看）。好奇号与毅力号的模型只在地表场景显示，轨道特写排除它们；其余 35 个任务与 2D 轨道图始终使用符号。特写中地图界面、轨道线和其他探测器全部隐藏，只保留返回按钮与名称题注，并保留星空；地球与太阳按探测器的真实位置计算方向和真实视角大小，放在真实方向的远处（可能只是远处一个像素点或位于相机背后），不再把地球贴在模型旁，题注补当前距地/距日读数。模型保留 NASA 原始法线、金属度-粗糙度贴图，纯色材质按名称区分金/银箔膜、太阳翼与黑漆，并在特写中由以真实太阳、地球方向驱动的程序化环境反射与三点光照明，无贴图表面带轻微材质微变化。LRO 仅在地月系视图显示模型，太阳系视图保留符号并提供“切到地月系看 3D 模型”；近似轨道任务的特写保留 `≈` 标注，概览符号为虚线线描。
- **有光的观测台界面**：星图铺满视口，背景是干净的中性深空黑与分层星空（少量亮星、细密暗星与极淡银河带），不再有彩色星云或漂移光斑。界面只保留两种材质：顶部胶囊、时间条与缩放轨使用烟色控制层（唯一允许半透明与模糊的层）；列表、摘要/完整档案、浮层菜单与 About 全部是实色石墨面板，不做玻璃叠玻璃。太阳是场景和界面高光的唯一来源：行星与探测器由太阳照亮；控制层朝太阳一侧有 1.5px 暖白边缘光与柔和暖色洗光，方向与强度由太阳在屏幕上的真实位置驱动，太阳出屏或地月系看不到太阳时自动熄灭，不使用鼠标跟随高光。宽桌面（≥1180px）默认展开左侧实底探测器索引并显示图例，右侧详情为贴边全高实底档案栏；顶部工具条、时间条与地图控件自动避开两侧面板。DSTR 字标可点击回到初始视图。
- **发现性、聚合与可读性**：内太阳系密集探测器在 2D/3D 中按屏幕空间聚合成带数量的圆点，点击后放大展开；**点击星球本体（不是名称标签）**进入该行星系视图——行星居中、卫星、系内探测器与轨道圈展开，左侧探测器列表直接筛选到该行星系内的任务，筛选条可一键清除；**点击任意探测器**则直接进入它当前所在的行星系并选中（行星际巡航任务留在太阳系选中）；在行星系里**点击卫星本体**直接放大显示卫星（非月球卫星使用程序化表面纹理）；左上角苹果风格返回按钮（如 `‹ 火星 / 火星地表`、`‹ 地月系 / 月面`）与 Esc 逐级返回。3D 视角使用自由轨迹球，支持任意方向旋转、平移和缩放。2D 命中区桌面 20px / 触控 30px，3D 探测器按钮 40px。默认只显示行星与选中/悬停探测器的标签；打开“探测器标签”后，在放大后的 2D/3D 视图显示其他匹配探测器标签并做碰撞避让。时间条显示起止日期与 3 个中间日期刻度（移动端保留起止日期），速度按钮改为可展开的选项菜单。About 弹窗带焦点陷阱、背景 `inert` 与关闭回焦；选中结果通过 `aria-live` 播报。字体为 Inter Variable + 系统中文，数字等宽，全站只保留一个强调蓝，主要触控目标不小于 44px。
- **日心系 + 地月系**：内太阳系、太阳系全景、地月系三个范围；日心系支持“压缩 / 真实”距离比例和“视觉 / 真实大小”切换。地月系以地球为中心、以 km 为单位线性显示，地球与月球按真实半径比绘制。
- **天然“任务控制”体验**：实时走时、时间轴（过去 14 天 → 未来 30 天）、回放速度、单程光行时、距地/距日距离、相对太阳速度、任务里程碑与来源。
- **50 个在飞/在役的月球与深空主任务**（截至 2026-12-28 核验）：24 个 Horizons 星历任务（旅行者 1/2 号、新视野号、朱诺号、JUICE、欧罗巴快船、露西号、普赛克号、OSIRIS-APEX、赫拉号、隼鸟 2 号、LRO、Danuri、MRO、火星快车、ExoMars TGO、希望号、好奇号、ESCAPADE 双子、韦布望远镜、贝皮可伦坡号、帕克太阳探测器、太阳轨道飞行器），以及 26 个近似轨道任务（IMAP、Euclid、SOHO、ACE、Wind、DSCOVR、Aditya-L1、STEREO-A、毅力号、天问一号、天问二号、月船二号、嫦娥三号、嫦娥四号、玉兔二号、鹊桥号、MMX、鹊桥二号、月船三号推进模块、CAPSTONE、嫦娥五号轨道器、嫦娥六号轨道器、天都一号、天都二号、DRO-A、DRO-B）。
- **星历 + 近似轨道双轨**：有公开 Horizons 星历的任务走星历管线；暂无当前公开星历的活跃任务使用公开轨道根数或任务阶段做近似外推（两体 Kepler、日地/地月 L1/L2 拉格朗日点、表面固定等），界面用虚线图标、`≈` 前缀与“近似轨道”标记，不伪装成精确星历。
- **诚实的数据边界**：近似轨道只用于可视化，不能用于导航或测控；赫拉号（Hera）公开星历只到 2027-01-13，时间轴拖到之后会显示“无星历”，不会外推。不收录已结束/失败/未发射任务、纯近地轨道任务与搭乘的 CubeSat/次要载荷；独立的月球/深空技术试验卫星（如天都一/二号、DRO-A/B）按在役任务收录。详见 [DATA.md](./DATA.md)。
- **零成本**：纯静态 SPA，无后端/数据库/付费 API；GitHub Actions 定时取数，Cloudflare Pages 免费静态托管，代码以 MIT 许可发布（见 [LICENSE](./LICENSE)）。

## 快速开始

要求 Node.js 24（与 CI 一致；Vite 8 需要 Node 20.19+）。

```bash
npm install
npm run dev          # http://localhost:5173
```

仓库已提交一份生成于 **2026-12-24T20:00Z** 的基线数据（`public/data/`），因此不联网也能直接启动网站。刷新数据见下文。

## 技术栈

- **前端**：Vite 8 + React 19 + TypeScript 6；Zustand 状态管理；Canvas 2D + d3-zoom（2D）；Three.js + React Three Fiber + drei（3D，懒加载分包）；zod 运行时校验。
- **数据管线**：Node/TypeScript（`tsx` 运行），与前端共用坐标/星历数学代码。
- **测试**：Vitest 单元测试（113 个，含行星局部精细轨迹的二体传播/节点/不穿行星表面校验、卫星真实贴图与程序化地质配方/材质配置校验）；Playwright 端到端测试（45 个，覆盖 DSTR 字标与点击复位、宽桌面默认探测器索引与图例、太阳方向驱动的边缘光与出屏熄灭、实底内容面板与仅控制层玻璃、模型特写的深空背景与距离题注、无指针跟随高光、2D/3D 密集聚合与点击放大、命中区与键盘可达、探测器标签开关在 2D/3D 生效、星球大小模式在 2D/3D 共享与 URL 恢复、点击星球本体进入行星系并筛选任务、行星系内点击卫星放大与苹果风格返回按钮、行星系/卫星 URL 恢复、点击探测器进入当前所在行星系（朱诺号→木星系、JUICE 留在太阳系）、表面任务自动显示火星/月球全球图与浮窗、同址嫦娥四号/玉兔二号切换与里程、地月系 2D 下钻月面图、火星地表场景进入与返回、深层链接归一化、真实距离全景与远距探测器提示、按需探测器面板与排序/视图浮层、时间刻度与速度菜单、摘要/完整档案切换与焦点归还、2D/3D、按需 3D 模型仅在“近看”显示、LRO 进入有模型的近地月系、近似轨道模型保留 `≈`/虚线提示、时间控制、无星历状态、About 焦点陷阱与回焦、移动端与 360px 窄屏触控、移动端着陆卡与地表场景、1k 纹理按需加载、选目标避让、WebGL 降级）。
- **字体与素材**：Inter Variable（OFL，随包自托管）+ 苹方/系统中文无衬线字体；行星与月球纹理来自 Solar System Scope（CC BY 4.0）与 NASA New Horizons（冥王星），另有地球夜光贴图；9 颗主要天然卫星使用 NASA/JPL/USGS 公有领域与 CC 许可的全球地图（木卫二/木卫三/木卫四/火卫一/火卫二/土卫二/土卫三/土卫四/土卫五），其余卫星由 `satelliteTextures.ts` 按各自地质特征程序化生成（木卫一硫磺、土卫六橙霾、土卫一赫歇尔坑、土卫八双色、海卫一冰原等），所有天体的法线/粗糙度贴图在运行时由本地反照率或高度场派生；桌面使用 2k 原图、窄屏（≤940px）使用本地打包的 1k 版本，按当前场景范围与近看状态按需加载（太阳系总览只请求行星与月球，进入行星系/近看才加载对应卫星贴图）。3D 探测器模型来自 NASA 3D Resources 与 NASA VTAD（14 套，经离线减面、贴图压缩并保留法线/金属度-粗糙度贴图），轨道器在选中后后台预载、仅在近看特写中显示，好奇号/毅力号仅在地表场景中显示，均位于 `public/` 并随站点本地打包，不依赖外部图片或 CDN；星空、探测器符号与太阳光晕为程序绘制。模型与卫星地图署名见 [`public/models/CREDITS.md`](public/models/CREDITS.md) 与 [`public/textures/CREDITS.md`](public/textures/CREDITS.md)。

## 项目结构

```text
data/missions.yaml             唯一人工维护的任务目录（状态、orbit_mode、Horizons 编号或近似 orbit 配置、来源、里程碑）
scripts/
  plan-data.ts                 列出全部 Horizons 查询（调试/离线缓存用）
  fetch-snapshot.ts            抓取 Horizons + 本地生成近似轨道 → public/data/manifest.json + snapshot.json
  build-local-tracks.ts        为环行星探测器（含长周期朱诺号）生成目标天体中心的精细局部轨迹 → public/data/tracks/local/
  build-history.ts             生成每任务日心轨迹 + 月球任务地心轨迹（horizons 全历史 / approx 窗口轨迹）
  validate-data.ts             结构 + 语义校验（含 approx 分支，CI 发布闸门）
  lib/                         目录加载、Horizons 客户端、查询规划、CLI、近似轨道模型（approxOrbit.ts）
src/
  lib/                         类型/schema、天文数学、场景模型、格式化、数据加载、天体与探测器元数据（bodyVisuals.ts、probeModels.ts）、行星系探测器归属与近期轨迹（systemProbes.ts）、任务路由（missionRoute.ts）、着陆点/里程表（surfaceSites.ts）、行星细节贴图派生（planetMaps.ts）、探测器材质覆盖（probeMaterials.ts）、屏幕聚合（cluster.ts）、太阳光信号（sunLight.ts）
  store/useAppStore.ts         全局状态（视图、时间、筛选、选中、行星系、2D 全球图、地表场景…）
  hooks/                       useClock、useUrlSync、useTracks、useLocalTracks
  components/                  TopBar、SceneToolbar、SystemBackBar、MissionList、MissionDetail、TimeBar、AboutModal、Popover
  views/
    MapStage.tsx               2D/3D 切换 + 表面图/3D 懒加载 + WebGL 兜底
    Solar2D.tsx                Canvas 2D 轨道图（纹理球体 sprite、d3-zoom、系内探测器、标签避让、单色探测器符号、轨迹）
    SurfaceMap2D.tsx           2D 等距圆柱全球图、着陆点图钉与着陆浮窗
    SurfaceScene.tsx           好奇号/毅力号全屏火星地表场景（R3F + 程序化地形）
    surface/terrain.ts         火星地表高度场、岩石散布与天空配置
    bodySprites.ts             2D 球面 albedo sprite 预烘焙与土星环分层
    ProbeGlyph.tsx             单色线描探测器图标（轨道器 / 飞掠 / 巡视器 / 观测台）
    Solar3D.tsx                Three.js 场景 + DOM 标签/探测器覆盖层 + 两遍渲染 + 行星系轨道器 + “近看”镜头
    solar/BodyMeshes.tsx       3D PBR 行星（运行时派生的法线/海洋粗糙度）、太阳 shader、受光大气、受光土星环、地球云层与地月系统
    solar/SystemBodies.tsx     行星系与卫星特写的 3D 球体/轨道
    solar/ProbeModels.tsx      轨道器按需 3D 模型、PBR 材质分级/微表面、朝向/自转与程序化环境反射
scripts/probe-models/         3D 模型的一次性离线加工脚本与说明（不参与运行时/CI）
src/styles/global.css          设计令牌与轨道界面
src/styles/surface.css         全球图、浮窗与地表场景样式
tests/
  unit/                        Vitest（天文数学、Horizons 解析、场景、行星系探测器归属、局部精细轨迹、着陆点/里程、基线数据、天体/模型元数据、近似轨道模型）
  e2e/                         Playwright
  fixtures/                    真实 Horizons 响应样例（解析器测试）
public/textures/               本地纹理与 CREDITS.md（Solar System Scope CC BY 4.0、NASA/USGS 与 CC 许可卫星地图、程序化卫星表面说明）
public/models/probes/          14 套本地 3D 模型 GLB（Voyager/Juno/JWST/Parker/OSIRIS/Europa/Perseverance/Curiosity/MRO/LRO/ACE/Wind/DSCOVR/STEREO）
public/models/CREDITS.md       3D 模型来源、署名、改动与许可说明
public/data/                   生成的基线数据（manifest、snapshot、tracks）
.github/workflows/ci-deploy.yml  校验（含 E2E）+ 定时刷新数据 + 部署 Cloudflare Pages
LICENSE                        MIT（代码）；数据/模型/纹理/字体各自许可见 README 与 CREDITS
DATA.md                        数据来源、精度、覆盖表与限制
```

## 数据管线

```bash
npm run data:snapshot    # 滚动窗口：now-14d → now+30d，步长 6h，共约 178 帧
npm run data:local       # 目标天体中心的高采样局部轨迹（含朱诺号，窗外不联网）
npm run data:history     # 50 条日心轨迹 + 15 条地心轨迹（horizons 任务为发射至今，approx 任务为当前窗口）
npm run data:validate    # 结构、覆盖、地月/日地距离、轨迹索引、局部轨迹等检查
npm run data:all         # 以上四步
```

- **滚动快照**：太阳 + 十大天体（水星…冥王星、月球、地球）+ 50 个探测器，统一为**日心黄道 J2000**（AU、AU/天）。**horizons** 任务的探测器和天体位置来自 Horizons；**approx** 任务不请求 Horizons，而是由 `data/missions.yaml` 中的 `orbit` 配置在本地用近似模型生成完整窗口（6h 步长）。页面用位置 + 速度做三次 Hermite 插值，所以“现在”可以连续走时。
- **历史轨迹**：`horizons` 任务为 `launch → 参考时刻`，按任务节奏选择步长（约 800–3200 点）；Horizons 在发射日 00:00 尚无星历时，管线会自动把起点回退到 Horizons 公布的最早时刻并写入轨迹备注。LRO、Danuri 等 `category: moon` 任务另有一份**以地球为中心**（`CENTER='500@399'`，km）的轨迹，用于地月系。`approx` 任务只生成当前窗口的轨迹（178 点，`approx: true`，虚线显示），不伪造发射以来的完整历史。
- **行星系统局部轨迹**：6 小时采样无法描述周期 2–8 小时的环行星轨道，也抓不住朱诺号这类高偏心率长周期轨道的近木点；`data:local` 为捕获在行星系内的环行星探测器生成目标行星中心的精细轨迹（Horizons 任务由 6h 节点的位置/速度做双向二体传播细分，节点与星历一致；长周期轨道按距行星远近自适应加密到 1 分钟；近似轨道任务按开普勒根数展开并按偏近点角加密采样），行星系视图据此绘制平滑轨道并定位当前标记，2D 在轨道平面内投影。
- **覆盖不足的处理**：Hera 公开星历只到 2027-01-13；快照会保留真实覆盖并截断，页面对之后时刻显示“无星历”。
- **发布闸门**：`data:validate` 检查每个任务的覆盖（当前至少 +5 天、其余 +30 天，Hera 例外）、地月距离 35–41 万 km、日地距离 0.97–1.03 AU、轨迹单调性等；CI 中任一步失败都不会上传新版本，上一版保持在线。

常用参数：

```bash
# 复用 .cache/horizons-raw/ 下的原始 Horizons 响应（离线/弱网调试）
npm run data:snapshot -- --use-cache --now=2026-12-24T20:00:00Z
npm run data:history  -- --use-cache --now=2026-12-24T20:00:00Z

# 固定参考时刻（可复现构建；也可用环境变量 DATA_NOW）
npm run data:plan -- --now=2026-12-24T20:00:00Z   # 写出 .cache/queries.json 供排障
```

运行环境需要能访问 `https://ssd.jpl.nasa.gov/api/horizons.api`。GitHub Actions 的 Ubuntu runner 可以直接访问；若本地网络受限，可改用 [workflow_dispatch](.github/workflows/ci-deploy.yml) 在 Actions 中刷新并部署，或继续使用仓库里的基线数据开发界面。

## 测试

```bash
npm test             # Vitest：113 个单元测试
npm run test:e2e     # 构建 + Playwright：45 个浏览器测试（需要可用浏览器）
```

- 本地 Windows：`playwright.config.ts` 自动使用系统自带的 **Microsoft Edge**（`channel: 'msedge'`），无需下载 Chromium。
- 其他系统：先执行 `npx playwright install chromium`（Linux 可加 `--with-deps`）。
- CI 使用 Playwright Chromium，并带 `--enable-unsafe-swiftshader` 以便无 GPU 环境渲染 3D / WebGL 降级测试。软件 WebGL（SwiftShader/llvmpipe/WARP/Basic Render Driver 等）会自动降低分辨率并跳过法线/粗糙度派生贴图，但仍保留大气层与云层；可用 `?quality=full` 或 `?quality=lite` 手动强制（会记在本地）。

## 部署到 Cloudflare Pages（零成本）

线上地址：<https://deep-space-tracking-records.pages.dev/>（Cloudflare Pages 项目 `deep-space-tracking-records`）。

构建产物是约 28 MB 的纯静态目录。仓库里 [`.github/workflows/ci-deploy.yml`](.github/workflows/ci-deploy.yml) 的行为：

- **PR / push**：`verify` 跑数据校验、单测、构建、Playwright E2E（含 3D 与移动端）。
- **push 到 `main`**：部署任务**等待 `verify` 通过**后再实时抓 Horizons、校验、单测、构建，并用 `wrangler pages deploy` 上传 `dist/`。
- **每 6 小时定时 + 手动 `workflow_dispatch`**：跳过 E2E 以节省私有仓库 Actions 分钟数，但仍执行抓数、校验、单测、构建与部署；任一步失败都会在上传前停止，上一版继续在线。

一次性上线配置：

1. 把仓库推送到 GitHub（私有仓库可用，`main` 分支；仓库里只应是本项目文件，别带入 `.cache/`、`node_modules/`、`dist/` 或无关大文件）。
2. 在 Cloudflare 控制台创建一个 **Pages** 项目，类型选 **Direct Upload**（不要连接 Git，也不需要构建命令），名称例如 `deep-space-tracking-records`；如果这个全局子域已被占用就换一个名字（已有项目请沿用现有名称，避免断链），并记住它——后面访问地址是 `https://<项目名>.pages.dev`。工作流**不会替你创建项目**，只向已有项目上传。
3. 在 Cloudflare 创建 API Token，权限给 **Cloudflare Pages → Edit**，并找到 Account ID。
4. 在 GitHub 仓库 Settings → Secrets and variables → Actions 中配置：
   - **Secrets**：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
   - **Variables**：`CLOUDFLARE_PAGES_PROJECT`（值就是第 2 步的 Pages 项目名）
5. 在 Actions 页手动运行一次 `Verify, refresh data & deploy`（或 push 一次）。成功后访问 `https://<项目名>.pages.dev`。首次必须看日志里的 Deploy 步骤确实上传成功——凭据缺失时工作流只会 warning 后“绿色跳过”，不会报错。
6. 部署后把 `index.html` 里 `og:image` / `twitter:image` 的相对路径以及待补的 `canonical` / `og:url` 改成最终线上地址（`https://<项目名>.pages.dev/` 或绑定后的自定义域名）；这只影响分享卡片与搜索引擎规范地址。

PR 只跑 `verify`，不会部署；未配置 Cloudflare 凭据时，工作流仍会完成取数、校验、单测、构建，只是不上传。

> **大陆访问与域名**：`*.pages.dev` 在国内可能偶有波动（`*.workers.dev` 则经常不可用）；如果主要读者在中国大陆，建议在 Pages 项目里绑定一个自定义域名（Cloudflare 自动 HTTPS）。构建产物是纯静态文件且要求部署在**域名根路径**（`/textures/` 与 `/models/` 是根绝对路径），迁移到其他静态托管/国内 CDN 时也需要根路径；自定义域名/国内备案是唯一可能产生费用的可选项。

**私有仓库 Actions 额度**：免费 2000 分钟/月。按每 6 小时一次、单次约 3–5 分钟估算，定时刷新约 360–600 分钟/月，余量足够；首日运行后请核对实际耗时，吃紧时可把 cron 改为每 12 小时或公开仓库。GitHub 会在仓库连续 60 天无提交活动后停用定时工作流，届时推送一次小改动或改用外部 cron 调 `workflow_dispatch` 即可。

### 零成本清单

| 项目 | 方案 | 费用 |
| --- | --- | --- |
| 托管与带宽 | Cloudflare Pages 免费套餐 | 0 |
| 定时取数与部署 | GitHub Actions 免费额度（公开仓库免费，私有仓库每月 2000 分钟） | 0 |
| 星历数据 | NASA/JPL-Caltech Horizons System（无需 API Key） | 0 |
| 依赖与字体 | 开源 npm 包；OFL 字体随包打包 | 0 |
| 域名 | 默认 `*.pages.dev` 子域名 | 0 |
| 后端 / 数据库 / 地图 SDK | 不需要 | 0 |

## 维护与新增任务

1. 核对官方任务页面，确认任务仍在役；在 `data/missions.yaml` 添加条目（中英文名、短标签、机构、类别、目标、阶段、发射日期、简介、里程碑、来源 URL）。
2. 有公开 Horizons 编号且覆盖可用时，填 `command`（默认 `orbit_mode: horizons`）；没有当前公开星历但能找到可靠公开轨道根数/任务阶段时，填 `orbit_mode: approx`、`orbit`、`orbit_note` 与可选 `glyph`，不要编造星历。
3. 运行 `npm run data:all`（approx 任务不需要联网；horizons 任务使用缓存或实时查询）。
4. 运行 `npm test`、`npm run build`、`npm run test:e2e`。`status_checked` 与“数据说明”的任务数会自动更新。

**注意**：Hera 的公开星历在 2027-01-13 之后没有数据。到 2027-01-13 之后，滚动快照校验会因 Hera 不再覆盖当前时刻而失败（这是有意的：停发而非发布缺星数据）。届时请按上述流程核对 Hera 的新星历或官方状态，更新目录后再部署。`AboutModal` 中的任务范围与近似轨道说明也建议随目录变化复核。

## 已知限制

- 科普/展示工具，**不可用于导航、测控或轨道安全分析**。
- 不接入实时遥测；未来位置是星历预测。
- 太阳系视图中星球大小由真实半径派生：视觉模式按平方根压缩比例并为非太阳行星设置最小可读尺寸（避免内行星在全景下仅 1–3 像素并被聚合标签遮挡，保持真实大小顺序），真实大小模式按 1:1 半径比（小行星在全景下极小，需放大查看）；行星系与地月系 3D 镜头默认偏向太阳照亮的一侧，便于看清材质。探测器尺寸经过放大。天然卫星的轨道半径与周期取真实平均值，相位为近似值，不用于导航；视觉模式下卫星轨道距离按行星半径的平方根压缩显示。真实距离全景以行星系统（约 50 AU）为界，旅行者号等更远的探测器需切回压缩距离查看；压缩视图只压缩画面，距离读数始终为真实值。纹理来自公开行星/卫星地图，不代表实时云层或光照；没有公开全球地图的卫星使用程序化地质表面，仅用于展示，不代表真实地貌。
- **3D 模型是展示用道具**：仅在轨道“近看 3D 模型”特写中显示 13 个非表面任务（共 14 套 GLB，选中后后台按需加载）的模型，2D/3D 轨道概览中所有任务（含 35 个未建模任务）都保持线描符号；好奇号/毅力号只在其火星地表示意场景中显示模型，不参与轨道特写；LRO 模型只在地月系视图显示；近似轨道任务在概览中使用虚线符号与 `≈` 标注。模型经减面、贴图压缩并保留法线/金属度-粗糙度贴图，尺寸放大，不代表工程构型或真实比例，也不保证与最新任务状态同步。
- **着陆点、里程与地表场景不是遥测**：5 个表面资产的着陆坐标、累计里程由 `src/lib/surfaceSites.ts` 人工整理并标注截止日期与来源；地图图钉是着陆点，不是实时位置；里程是累计行驶距离，不是直线位移。好奇号/毅力号地表场景是程序化示意重建，不代表真实地形、光照或巡视路线；嫦娥三号、嫦娥四号、玉兔二号只有全球图与浮窗。
- **近似轨道不是星历**：`orbit_mode: approx` 的任务使用两体根数、L1/L2 点或表面位置近似，位置误差可能很大（尤其天问二号的相位、天问一号/月船二号的轨道取向与相位），仅用于展示任务大致所在区域；界面以虚线图标、`≈` 与“近似轨道”明确标注。
- 行星参考轨道来自 J2000 平均轨道根数，仅作参照；位置与轨迹才来自星历。
- 中国探测器（嫦娥、天问等）与其他缺少公开实时星历的在役任务以**近似轨道**收录（虚线 + `≈` 标注，不代表精确星历）；仍未确认在役状态或缺少可靠轨道依据的候选（如其他商业月球任务、嫦娥七号等）暂不收录，避免用无依据的位置充数。完整名单与排除原因见 [DATA.md](./DATA.md)。

## 使用与署名

星历与任务信息来源：NASA/JPL-Caltech（JPL Horizons System）、NASA Science、ESA、JAXA、KARI 等，详见各任务详情面板。本项目与 NASA/JPL 或任何航天机构无隶属或背书关系，不使用机构标志。代码以 [MIT 许可](./LICENSE)发布；星历数据、模型、纹理与字体沿用各自来源的署名与许可，详见 [DATA.md](./DATA.md)、[public/models/CREDITS.md](public/models/CREDITS.md) 与 [public/textures/CREDITS.md](public/textures/CREDITS.md)（3D 模型还包括 NASA VTAD 制作的内容）。
