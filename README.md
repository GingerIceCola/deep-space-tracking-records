# 深空去向 · Deep Space Now

一个零运行成本的静态网站：把人类目前仍在工作的月球与深空探测器放在同一张可交互的星图上，回答三个问题——**它现在在哪、离我们多远、正在飞向哪里**。同时提供 2D 与 3D 轨道图。

> 位置来自 NASA/JPL-Caltech **JPL Horizons** 的公开星历，或明确标注的**近似轨道**（无当前公开星历的在役任务）；**不是实时遥测**，未来 30 天为预测。详见 [DATA.md](./DATA.md)。

## 截图

| 2D 太阳系全景（选中旅行者 1 号） | 3D 轨道场景 |
| --- | --- |
| ![2D 轨道图](docs/screenshot-2d.png) | ![3D 轨道图](docs/screenshot-3d.png) |

| 地月系（LRO） | 移动端 |
| --- | --- |
| ![地月系](docs/screenshot-earth-moon.png) | ![移动端](docs/screenshot-mobile.png) |

| 近似轨道任务（毅力号） | 选中旅行者 1 号时的 3D 模型与“近看”入口 |
| --- | --- |
| ![近似轨道任务](docs/screenshot-approx.png) | ![选中探测器时的 3D 模型](docs/screenshot-3d-model.png) |

| 3D 模型特写（韦布望远镜） | 移动端 3D 模型特写（详情面板让位） |
| --- | --- |
| ![韦布望远镜 3D 模型特写](docs/screenshot-3d-model-closeup.png) | ![移动端 3D 模型特写](docs/screenshot-mobile-model.png) |

| 3D 模型特写（欧罗巴快船） | 3D 模型特写（毅力号，保留 ≈ 与虚线光晕） |
| --- | --- |
| ![欧罗巴快船 3D 模型特写](docs/screenshot-3d-model-europa.png) | ![毅力号 3D 模型特写](docs/screenshot-3d-model-perseverance.png) |

截图使用基线快照（2026-12-24T20:00Z）生成；线上数字会随每次星历刷新而变化。

## 亮点

- **2D / 3D 共用一套状态**：视图、时刻、选中探测器、目标类别、场景预设、距离比例都同步；可分享 URL 还原现场。
- **真实太阳系**：2D 俯视轨道图与 3D 场景都使用本地打包的行星纹理、受光球体、土星环、地球云层与地月系统，不再是色点；探测器默认使用单色线描符号。
- **按需出现的 3D 探测器模型**：在 3D 视图中选中已建模的 15 个任务之一（旅行者 1/2 号、朱诺号、韦布望远镜、帕克太阳探测器、OSIRIS-APEX、欧罗巴快船、毅力号、好奇号、MRO、LRO、ACE、Wind、DSCOVR、STEREO-A）时，该探测器的符号才替换为 3D 模型，GLB 也到选中时才加载；其余 24 个任务与 2D 视图始终保持线描符号，场景不会堆满模型。选中后可点“近看”飞到单个模型的特写，再点或“复位”回到全景。LRO 仅在地月系视图显示，太阳系视图保留符号并提供“切到地月系看 3D 模型”；近似轨道任务的模型保留 `≈` 与虚线光晕。
- **纸面编辑风格**：暖灰白纸面外壳配深墨色轨道展板，以留白、发丝线与字号字重建立层级；每个指标只保留数值、单位与来源。
- **日心系 + 地月系**：内太阳系、太阳系全景、地月系三个范围；日心系支持“压缩距离 / 真实距离”。地月系以地球为中心、以 km 为单位线性显示。
- **天然“任务控制”体验**：实时走时、时间轴（过去 14 天 → 未来 30 天）、回放速度、单程光行时、距地/距日距离、相对太阳速度、任务里程碑与来源。
- **39 个在飞/在役的月球与深空主任务**（截至 2026-12-25 核验）：原有 24 个 Horizons 星历任务（旅行者 1/2 号、新视野号、朱诺号、JUICE、欧罗巴快船、露西号、普赛克号、OSIRIS-APEX、赫拉号、隼鸟 2 号、LRO、Danuri、MRO、火星快车、ExoMars TGO、希望号、好奇号、ESCAPADE 双子、韦布望远镜、贝皮可伦坡号、帕克太阳探测器、太阳轨道飞行器），新增 IMAP、Euclid、SOHO、ACE、Wind、DSCOVR、Aditya-L1、STEREO-A、毅力号、天问一号、天问二号、月船二号、嫦娥四号、玉兔二号、鹊桥号。
- **星历 + 近似轨道双轨**：有公开 Horizons 星历的任务走星历管线；暂无当前公开星历的活跃任务使用公开轨道根数或任务阶段做近似外推（两体 Kepler、日地/地月 L1/L2 拉格朗日点、表面固定等），界面用虚线图标、`≈` 前缀与“近似轨道”标记，不伪装成精确星历。
- **诚实的数据边界**：近似轨道只用于可视化，不能用于导航或测控；赫拉号（Hera）公开星历只到 2027-01-13，时间轴拖到之后会显示“无星历”，不会外推。不收录已结束/失败/未发射任务、纯近地轨道任务与搭乘 CubeSat。详见 [DATA.md](./DATA.md)。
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
- **测试**：Vitest 单元测试（51 个）；Playwright 端到端测试（17 个，覆盖 2D/3D、按需 3D 模型与控制条/详情面板“近看”、近似轨道模型保留 `≈`/虚线提示、月球模型只在“地月系”显示并提供切换、时间控制、无星历状态、移动端、WebGL 降级）。
- **字体与素材**：Space Grotesk / JetBrains Mono（OFL，随包自托管）、系统中文无衬线字体；行星与月球纹理来自 Solar System Scope（CC BY 4.0）与 NASA New Horizons（冥王星），3D 探测器模型来自 NASA 3D Resources 与 NASA VTAD（14 套，经离线减面、压缩与降饱和），均位于 `public/` 并随站点本地打包，不依赖外部图片或 CDN；星空、探测器符号与太阳光晕为程序绘制。模型署名见 [`public/models/CREDITS.md`](public/models/CREDITS.md)。

## 项目结构

```text
data/missions.yaml             唯一人工维护的任务目录（状态、orbit_mode、Horizons 编号或近似 orbit 配置、来源、里程碑）
scripts/
  plan-data.ts                 列出全部 Horizons 查询（调试/离线缓存用）
  fetch-snapshot.ts            抓取 Horizons + 本地生成近似轨道 → public/data/manifest.json + snapshot.json
  build-history.ts             生成每任务日心轨迹 + 月球任务地心轨迹（horizons 全历史 / approx 窗口轨迹）
  validate-data.ts             结构 + 语义校验（含 approx 分支，CI 发布闸门）
  lib/                         目录加载、Horizons 客户端、查询规划、CLI、近似轨道模型（approxOrbit.ts）
src/
  lib/                         类型/schema、天文数学、场景模型、格式化、数据加载、天体与探测器展示元数据（bodyVisuals.ts、probeModels.ts）
  store/useAppStore.ts         全局状态（视图、时间、筛选、选中、跟随…）
  hooks/                       useClock、useUrlSync、useTracks
  components/                  TopBar、SceneToolbar、MissionList、MissionDetail、TimeBar、AboutModal
  views/
    MapStage.tsx               2D/3D 切换 + 懒加载 + WebGL 兜底
    Solar2D.tsx                Canvas 2D 轨道图（纹理球体 sprite、d3-zoom、标签避让、单色探测器符号、轨迹）
    bodySprites.ts             2D 球面 albedo sprite 预烘焙与土星环分层
    ProbeGlyph.tsx             单色线描探测器图标（轨道器 / 飞掠 / 巡视器 / 观测台）
    Solar3D.tsx                Three.js 场景 + DOM 标签/探测器覆盖层 + 两遍渲染与“近看”镜头
    solar/BodyMeshes.tsx       3D 纹理行星、太阳光晕、土星环、地球云层与大气、地月系统
    solar/ProbeModels.tsx      选中探测器的按需 3D 模型、调色/朝向/自转与本地程序化环境光
scripts/probe-models/         3D 模型的一次性离线加工脚本与说明（不参与运行时/CI）
src/styles/global.css
tests/
  unit/                        Vitest（天文数学、Horizons 解析、场景、基线数据、天体/模型元数据、近似轨道模型）
  e2e/                         Playwright
  fixtures/                    真实 Horizons 响应样例（解析器测试）
public/textures/               本地纹理与 CREDITS.md（Solar System Scope CC BY 4.0 + NASA 冥王星地图）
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
npm run data:history     # 39 条日心轨迹 + 6 条地心轨迹（horizons 任务为发射至今，approx 任务为当前窗口）
npm run data:validate    # 结构、覆盖、地月/日地距离、轨迹索引等检查
npm run data:all         # 以上三步
```

- **滚动快照**：太阳 + 十大天体（水星…冥王星、月球、地球）+ 39 个探测器，统一为**日心黄道 J2000**（AU、AU/天）。**horizons** 任务的探测器和天体位置来自 Horizons；**approx** 任务不请求 Horizons，而是由 `data/missions.yaml` 中的 `orbit` 配置在本地用近似模型生成完整窗口（6h 步长）。页面用位置 + 速度做三次 Hermite 插值，所以“现在”可以连续走时。
- **历史轨迹**：`horizons` 任务为 `launch → 参考时刻`，按任务节奏选择步长（约 800–3200 点）；Horizons 在发射日 00:00 尚无星历时，管线会自动把起点回退到 Horizons 公布的最早时刻并写入轨迹备注。LRO、Danuri 等 `category: moon` 任务另有一份**以地球为中心**（`CENTER='500@399'`，km）的轨迹，用于地月系。`approx` 任务只生成当前窗口的轨迹（178 点，`approx: true`，虚线显示），不伪造发射以来的完整历史。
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
npm test             # Vitest：51 个单元测试
npm run test:e2e     # 构建 + Playwright：17 个浏览器测试（需要可用浏览器）
```

- 本地 Windows：`playwright.config.ts` 自动使用系统自带的 **Microsoft Edge**（`channel: 'msedge'`），无需下载 Chromium。
- 其他系统：先执行 `npx playwright install chromium`（Linux 可加 `--with-deps`）。
- CI 使用 Playwright Chromium，并带 `--enable-unsafe-swiftshader` 以便无 GPU 环境渲染 3D / WebGL 降级测试。

## 部署到 Cloudflare Pages（零成本）

构建产物是约 17 MB 的纯静态目录。仓库里 [`.github/workflows/ci-deploy.yml`](.github/workflows/ci-deploy.yml) 的行为：

- **PR / push**：`verify` 跑数据校验、单测、构建、Playwright E2E（含 3D 与移动端）。
- **push 到 `main`**：部署任务**等待 `verify` 通过**后再实时抓 Horizons、校验、单测、构建，并用 `wrangler pages deploy` 上传 `dist/`。
- **每 6 小时定时 + 手动 `workflow_dispatch`**：跳过 E2E 以节省私有仓库 Actions 分钟数，但仍执行抓数、校验、单测、构建与部署；任一步失败都会在上传前停止，上一版继续在线。

一次性上线配置：

1. 把仓库推送到 GitHub（私有仓库可用，`main` 分支；仓库里只应是本项目文件，别带入 `.cache/`、`node_modules/`、`dist/` 或无关大文件）。
2. 在 Cloudflare 控制台创建一个 **Pages** 项目，类型选 **Direct Upload**（不要连接 Git，也不需要构建命令），名称例如 `deep-space-now`；如果这个全局子域已被占用就换一个名字（如 `deep-space-now-cn`），并记住它——后面访问地址是 `https://<项目名>.pages.dev`。工作流**不会替你创建项目**，只向已有项目上传。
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
- 太阳系视图中天体和探测器尺寸经过放大；压缩视图只压缩画面，距离读数始终为真实值。纹理来自公开行星地图，不代表实时云层或光照。
- **3D 模型是展示用道具**：仅 3D 视图中被选中的已建模任务（15 个任务 / 14 套 GLB，按需加载）显示模型，其余 24 个任务与 2D 视图保持线描符号；LRO 模型只在地月系视图显示；近似轨道模型仍以 `≈` 与虚线光晕标注。模型经减面、贴图压缩与降饱和，尺寸放大，不代表工程构型或真实比例，也不保证与最新任务状态同步。
- **近似轨道不是星历**：`orbit_mode: approx` 的任务使用两体根数、L1/L2 点或表面位置近似，位置误差可能很大（尤其天问二号的相位、天问一号/月船二号的轨道取向与相位），仅用于展示任务大致所在区域；界面以虚线图标、`≈` 与“近似轨道”明确标注。
- 行星参考轨道来自 J2000 平均轨道根数，仅作参照；位置与轨迹才来自星历。
- 中国探测器（嫦娥、天问等）目前没有可用的公开实时星历，未收录；没有用模拟位置补位。完整名单与排除原因见 [DATA.md](./DATA.md)。

## 使用与署名

星历与任务信息来源：NASA/JPL-Caltech（JPL Horizons System）、NASA Science、ESA、JAXA、KARI 等，详见各任务详情面板。本项目与 NASA/JPL 或任何航天机构无隶属或背书关系，不使用机构标志。代码以 [MIT 许可](./LICENSE)发布；星历数据、模型、纹理与字体沿用各自来源的署名与许可，详见 [DATA.md](./DATA.md)、[public/models/CREDITS.md](public/models/CREDITS.md) 与 [public/textures/CREDITS.md](public/textures/CREDITS.md)（3D 模型还包括 NASA VTAD 制作的内容）。
