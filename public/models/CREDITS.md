# 3D 模型来源与署名

`public/models/probes/` 下的 GLB 来自 **NASA 3D Resources**（NASA Science 网站、NASA GitHub
`nasa/NASA-3D-Resources`）与 **NASA VTAD**（Visualization Technology Applications and Development，NASA
Science 资源页提供的 GLB），由本站离线加工后本地打包。它们只用于科普展示，不代表工程构型，
NASA 也不对本项目提供任何背书。

NASA 的模型与图像一般可自由用于教育、科普与信息用途，但须遵守
[NASA Images and Media Usage Guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)：
不得暗示 NASA 认可本站，不得使用 NASA 标志、徽章等作为站点标识。下表列出每个文件的来源页、
原始署名（页面未标注的写“页面未单独署名”）以及本站所做的改动。

## 模型清单（14 套，对应 15 个在役任务）

| 本站文件 | 对应任务 | NASA 原始文件 / 来源页 | 署名 | 改动 |
| --- | --- | --- | --- | --- |
| `probes/voyager.glb` | 旅行者 1 号、2 号（`voyager-1`、`voyager-2`） | `Voyager Probe (B).glb` — <https://science.nasa.gov/3d-resources/voyager-probe-b/> | NASA/Michael D. Carbajal | 解码 Draco；去相机/动画；统一坐标（天线 +Z）；按面积质心居中、RMS 半径归一；2 张 base-color 贴图降到 1024²/512² 并转 JPEG；按材质名称分级金属度/粗糙度（箔膜、太阳翼、涂装）；几何量化；未减面 |
| `probes/juno.glb` | 朱诺号（`juno`） | `Juno (A).glb` — <https://science.nasa.gov/3d-resources/juno-a/> | 页面未单独署名（NASA 3D Resources） | 解码 Draco；去非必要材质扩展与多余贴图；7 张 base-color 贴图降采样并转 JPEG；统一坐标（高增益天线 +Z）；居中/归一；按材质名称分级金属度/粗糙度（箔膜、太阳翼、黑漆）；几何量化；未减面 |
| `probes/jwst.glb` | 詹姆斯·韦布空间望远镜（`jwst`） | `James Webb Space Telescope (B).glb` — <https://science.nasa.gov/3d-resources/james-webb-space-telescope-b/> | NASA/Christopher R. Meaney | 解码 Draco；去 UV/原法线后焊接并减面（99,239 → 27,940 三角面）；按 46° 折痕重建平滑法线；统一坐标（遮阳罩受晒法线 +Z）；居中/归一；颜色轻微降饱和并压暗纯白高光；按材质名称分级金属度/粗糙度（镜面金、遮阳罩箔膜、黑漆）；几何量化 |
| `probes/parker.glb` | 帕克太阳探测器（`parker-solar-probe`） | `Parker Solar Probe.glb` — <https://science.nasa.gov/3d-resources/parker-solar-probe/> | NASA/Matthew J. Garcia | 解码 Draco；去相机/动画；减面（39,257 → 28,290 三角面）；统一坐标（隔热罩法线 +Z）；居中/归一；2 张小贴图降采样并转 JPEG；颜色轻微降饱和并压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/osiris-rex.glb` | OSIRIS-APEX（`osiris-apex`） | `OSIRIS-REx.glb` — <https://science.nasa.gov/3d-resources/origins-spectral-interpretation-resource-identification-and-security-regolith-explorer-osiris-rex/> | NASA/Christopher R. Meaney | 解码 Draco；去原法线后焊接并减面（184,407 → 89,064 三角面；大量独立小零件使网格优化器无法再降）；按 46° 折痕重建平滑法线；统一坐标（高增益天线 +Z）；居中/归一；颜色轻微降饱和并压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/europa-clipper.glb` | 欧罗巴快船（`europa-clipper`） | `clipper_spacecraft.glb`（VTAD）— <https://science.nasa.gov/resource/europa-clipper-3d-model/> | NASA VTAD | 去法线/切线/颜色但保留 UV 后焊接并减面（203,662 → 42,484 三角面）；按 46° 折痕重建平滑法线；居中/归一；保留 13 张 base-color（≤512²，源图 256² 者不放大）、16 张法线贴图（256²/512²）与 14 张金属度-粗糙度贴图（256²/512²），全部转 JPEG（法线/金属粗糙度用 4:4:4 色度）；材质因子沿用贴图；几何量化；太阳翼受晒面保持 +Z |
| `probes/perseverance.glb` | 毅力号火星车（`perseverance`） | `25042_Perseverance.glb`（VTAD）— <https://science.nasa.gov/resource/mars-perseverance-rover-3d-model/> | NASA/JPL-Caltech | 与 3D Resources 的 4.76 MB 版本对比后选用 VTAD 无动画版本；保留 UV 去法线后焊接并减面（199,309 → 35,874 三角面）；按 46° 折痕重建平滑法线；居中/归一；保留 base-color 贴图 ≤512²、10 张法线贴图 ≤512²、1 张金属度-粗糙度贴图 ≤512²（JPEG）；按材质名称/贴图分级金属度与粗糙度；透明/玻璃材质统一为不透明；几何量化 |
| `probes/curiosity.glb` | 好奇号火星车（`curiosity`） | `Curiosity_static.glb`（VTAD）— <https://science.nasa.gov/resource/curiosity-3d-model/> | NASA VTAD | 3D Resources 只提供 `.blend`，因此选用 VTAD GLB；减面（51,305 → 36,967 三角面，保留原法线）；居中/归一；保留 base-color 贴图 ≤512² 与 1 张车轮法线贴图 ≤512²（JPEG）；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/mro.glb` | 火星勘测轨道器（`mro`） | `24884_MRO.glb`（VTAD）— <https://science.nasa.gov/resource/mars-reconnaissance-orbiter-3d-model/> | NASA/JPL-Caltech | 与 3D Resources A 版对比后选用更干净的 VTAD 版本；14,777 三角面未减面；整体绕 X +90° 使高增益天线/太阳翼法线指向 +Z；居中/归一；保留 base-color 贴图 ≤512² 与 4 张箔膜法线贴图 ≤512²（JPEG）；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/lro.glb` | 月球勘测轨道器（`lro`） | `Lunar Reconnaissance Orbiter (A).glb` — <https://science.nasa.gov/3d-resources/lunar-reconnaissance-orbiter-a/> | NASA/Christopher R. Meaney | A 版（76,349 三角面、纯材质色）对比 B 版后选用 A 版；去 UV/原法线后焊接、减面到 33,283 三角面，按 46° 折痕重建平滑法线；居中/归一；颜色轻微降饱和并压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/ace.glb` | 先进成分探测器（`ace`） | `Advanced Composition Explorer.glb` — <https://science.nasa.gov/3d-resources/advanced-composition-explorer/> | NASA/Christopher R. Meaney | 解码 Draco；25,778 三角面未减面；整体绕 X +90° 使自旋轴（太阳翼四连十字 / 磁强计伸杆方向）指向 +Z；居中/归一；纯材质色轻微降饱和、压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/wind.glb` | 风号（`wind`） | `Wind.glb` — <https://science.nasa.gov/3d-resources/wind/> | NASA/Christopher R. Meaney | 解码 Draco；25,844 三角面未减面；绕 X +90° 对齐自旋轴到 +Z；居中/归一；纯材质色轻微降饱和、压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/dscovr.glb` | 深空气候观测站（`dscovr`） | `Deep Space Climate Observatory (DSCOVR) (Triana).glb` — <https://science.nasa.gov/3d-resources/deep-space-climate-observatory-dscovr-triana/> | 页面未单独署名（NASA 3D Resources） | 解码 Draco；8,786 三角面未减面；居中/归一；纯材质色轻微降饱和、压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |
| `probes/stereo-a.glb` | STEREO-A（`stereo-a`） | `Solar TErrestrial RElations Observatory (STEREO).glb` — <https://github.com/nasa/NASA-3D-Resources/tree/master/3D%20Models/Solar%20TErrestrial%20RElations%20Observatory%20(STEREO)> | 仓库未标注署名（NASA 3D Resources；无对应在线的 3d-resources 页面） | 解码 Draco；去 UV/原法线后焊接并减面（41,169 → 24,560 三角面），按 46° 折痕重建平滑法线；绕 X +90° 使太阳翼/天线法线指向 +Z；居中/归一；纯材质色轻微降饱和、压暗纯白高光；按材质名称分级金属度/粗糙度；几何量化 |

> 近似轨道任务的模型（毅力号、ACE、Wind、DSCOVR、STEREO-A 等）仍保留界面上的 `≈` 标签与虚线光晕；LRO 模型只在地月系视图显示。

## 加工与复现

- 处理脚本与步骤见 [`scripts/probe-models/README.md`](../../scripts/probe-models/README.md) 与
  `scripts/probe-models/prepare.mjs`。原始 NASA 下载文件不提交到仓库（放在忽略的 `.cache/` 中）。
- 输出 GLB 只声明 `KHR_mesh_quantization`（three.js 原生支持，不需要额外解码器或 CDN），不含
  Draco、KTX2、外部贴图、相机、灯光或动画。带贴图的模型保留 base-color、法线（Normal）与
  金属度-粗糙度（MetallicRoughness）贴图；纯材质色模型在浏览器端叠加轻微的材质级微表面变化与
  程序化环境反射（不下载 HDR）。
- 未列入本表的 24 个任务继续使用站内绘制的单色线描符号（见 `src/views/ProbeGlyph.tsx` 与
  `src/views/Solar2D.tsx`），2D 轨道图也仍使用线描符号。

## 纹理与字体（非本批模型）

行星与月球纹理的署名见 [`public/textures/CREDITS.md`](../textures/CREDITS.md)（Solar System Scope
CC BY 4.0、NASA/New Horizons 冥王星地图）；字体为 Inter Variable（SIL OFL，随包自托管）。星历数据来自 NASA/JPL-Caltech Horizons，详见 `DATA.md`。
