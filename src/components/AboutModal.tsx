import { useEffect, useRef } from 'react';
import { TEXTURE_CREDIT } from '../lib/bodyVisuals';
import { formatDate, formatDateTime } from '../lib/format';
import { PROBE_MODELS } from '../lib/probeModels';
import type { Manifest } from '../lib/schema';

interface Props {
  open: boolean;
  manifest: Manifest;
  onClose: () => void;
}

export default function AboutModal({ open, manifest, onClose }: Props) {
  const modeledCount = Object.keys(PROBE_MODELS).length;
  const unmodeledCount = Math.max(0, manifest.missions.length - modeledCount);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Everything behind the dialog is inert while it is open.
    const backdrop = backdropRef.current;
    const siblings = backdrop?.parentElement
      ? Array.from(backdrop.parentElement.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== backdrop)
      : [];
    const prevInert = siblings.map((el) => el.inert);
    for (const el of siblings) el.inert = true;

    const focusables = () => {
      const dialog = dialogRef.current;
      if (!dialog) return [] as HTMLElement[];
      return Array.from(
        dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => el.offsetParent !== null);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !dialogRef.current?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialogRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => {
      (closeRef.current ?? dialogRef.current)?.focus();
    }, 30);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(t);
      siblings.forEach((el, i) => {
        el.inert = prevInert[i];
      });
      const previous = returnFocusRef.current;
      if (previous && previous.isConnected) {
        window.requestAnimationFrame(() => previous.focus({ preventScroll: true }));
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="about-modal panel-surface is-raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        tabIndex={-1}
      >
        <header className="about-head">
          <div>
            <span className="eyebrow">DSTR · DATA</span>
            <h2 id="about-title">数据、精度与比例说明</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="关闭数据说明">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="about-body">
          <section>
            <h3>这个网站是什么</h3>
            <p>
              Deep Space Tracking &amp; Records（DSTR）把仍在工作的月球与深空探测器放在同一张可交互星图上。
              位置分两类：有公开星历的走 NASA/JPL Horizons，没有当前公开星历的走明确标注的近似轨道。
              不是官方任务控制界面，也不接入探测器的实时遥测。
            </p>
          </section>

          <section>
            <h3>位置与派生读数</h3>
            <p>
              <strong>星历任务：</strong>探测器、太阳、行星与月球的位置和速度来自 NASA/JPL-Caltech 的{' '}
              <a href="https://ssd.jpl.nasa.gov/horizons/" target="_blank" rel="noreferrer noopener">
                JPL Horizons System
              </a>
              （VECTORS，日心黄道 J2000）。页面以构建时刻为中心覆盖过去 14 天与未来 30 天，每 6 小时一个采样点，
              用位置与速度做 Hermite 插值；未来 30 天为轨道预测，Horizons 原始时标 TDB 换算为 UTC 与北京时间。
            </p>
            <p>
              <strong>近似轨道任务：</strong>使用公开轨道根数或任务阶段做两体 Kepler 外推、日地/地月 L1、L2 拉格朗日点近似、
              表面任务固定于目标天体等模型。它们覆盖当前显示窗口，不代表精确轨迹，也不能用于导航、测控或碰撞分析；
              界面上以虚线图标、<code>≈</code> 前缀与“近似轨道”标记区分。距地/距日距离、速度与单程光行时
              由同一份状态实时计算（光行时 = 地心距离 ÷ 光速），近似任务同样适用。
            </p>
          </section>

          <section>
            <h3>任务范围</h3>
            <p>
              当前收录 {manifest.missions.length} 个在飞/在役的月球与深空主任务（核验至 {manifest.statusChecked}），
              包含政府与商业任务：有公开星历的优先使用星历，其余以近似轨道收录。不收录已结束、失败或未发射任务，
              仅近地轨道任务，以及搭乘的 CubeSat/次要载荷（独立的月球技术试验卫星如天都一/二号、DRO-A/B 按在役任务收录）。例如赫拉号（Hera）的公开星历只到 2027-01-13，
              超出后显示“无星历”而不外推。任务目录维护在 <code>data/missions.yaml</code>。
            </p>
          </section>

          <section>
            <h3>比例与视觉</h3>
            <ul>
              <li>
                <strong>日心系：</strong>压缩模式使用 <code>r′ = ln(1 + r) + 0.55 · (1 − e<sup>−r / 0.6</sup>)</code>
                （r 单位为 AU），只改变画面、不改变任何读数；真实距离模式按线性比例绘制，全景以行星系统为界（约 50 AU），
                更远的星际探测器可切回压缩距离查看。
              </li>
              <li>
                <strong>星球大小：</strong>半径由真实平均半径派生。视觉模式按 <code>r ∝ √R</code> 压缩，
                太阳始终最大、行星大小按真实排序，并为非太阳行星设最小可读尺寸（避免内行星在全景下只有几个像素或被聚合标签遮挡）；真实大小模式严格按真实半径比（太阳半径约为木星的 10 倍、地球的 109 倍），
                行星在全景下极小，需放大查看。
              </li>
              <li>
                <strong>地月系：</strong>以地球为中心、按真实公里数线性显示，视野半径约 56 万公里；
                地球与月球按真实半径比（约 0.273）绘制。
              </li>
              <li>
                <strong>天然卫星：</strong>太阳系视图另绘制月球、火卫一/二、木卫一至四、土卫一/二/三/四/五/六/八、
                天卫一至五、海卫一/八共 21 颗主要卫星。轨道半径与周期取真实平均值，相位为近似值，不用于导航；
                视觉模式下卫星轨道距离按“卫星轨道半径 / 行星半径”的平方根压缩，真实大小模式按真实比例。
                进入行星系视图可清楚看到卫星轨道与名称，点击卫星本体可放大观察；非月球卫星使用程序化表面纹理。
              </li>
              <li>
                <strong>点击行星系：</strong>点击 2D/3D 中的星球本体（不是名称标签）会进入该行星系视图，
                并把左侧探测器列表筛选到该行星系内的任务；点击任意探测器会直接进入它<strong>当前实际所在</strong>的行星系统并选中它
                （仍在行星际巡航的探测器留在太阳系并选中）。火星、木星等行星系视图与地月系一样会绘制当前在系内的探测器、
                符号和近 44 天快照窗口内的相对行星轨迹弧（朱诺号等长周期轨道也由近拱点加密的局部轨迹平滑呈现，2D 在轨道平面内投影；不向窗口外补数据）。行星系与地月系 3D 镜头默认偏向太阳照亮的一侧。在行星系里点击卫星本体可放大显示卫星。
                左上角的苹果风格返回按钮与 Esc 逐级返回上一级。
              </li>
              <li>
                <strong>全球平面图与地表：</strong>选中好奇号、毅力号、嫦娥三号、嫦娥四号或玉兔二号等表面任务时，2D 自动切换为该星球
                等距圆柱全球图，标注着陆点并打开浮窗显示坐标、着陆日期与巡视器累计里程（带“截至”日期与来源）；改选轨道器或在
                Earth–Moon 地月系 2D 点“月面图”可进入/离开月面图。着陆点是着陆位置，不是实时位置；里程是累计行驶距离，不是直线位移。
                好奇号与毅力号提供全屏火星地表场景，地表由程序化地形、岩石与天空重建，是示意场景，不是实景影像或真实地形数据；
                它们的月球车模型不会出现在轨道图或“近看 3D 模型”中。
              </li>
              <li>
                <strong>球体与符号：</strong>行星与月球使用真实纹理，其他卫星使用按代表色生成的程序化表面；2D 为俯视轨道图上的受光球体，
                3D 为实时受光的球体。探测器默认使用单色线描符号：实线表示星历任务，虚线 + <code>≈</code> 表示近似轨道，
                颜色只表示选中与状态。
              </li>
              <li>
                <strong>3D 模型：</strong>2D/3D 轨道概览中所有探测器都保持单色线描符号；已建模的轨道器/深空探测器（共 {modeledCount - 2} 个，
                包括旅行者 1/2 号、朱诺号、韦布望远镜、MRO、LRO 等）在选中后会后台按需预载 GLB，
                点击“近看 3D 模型”才在独立特写中渲染 3D 模型；行星系视图中选中系内轨道器同样可近看。好奇号与毅力号两个表面巡视器的模型
                只在火星地表场景中显示，不会在轨道图中漂浮。其余 {unmodeledCount} 个任务与 2D 轨道图始终使用符号。近看特写隐藏地图控件、轨道线和其他探测器，
                但保留星空；地球与太阳按探测器的真实位置计算方向和真实视角大小，放在真实方向的远处
                （可能只是远处一个像素点，或位于相机背后），不再把地球贴在模型旁边。LRO 仅在地月系视图显示模型
                （太阳系视图保留符号并提供“切到地月系看 3D 模型”）；近似轨道任务在概览中保持虚线线描与 <code>≈</code> 标注。
                模型来自 NASA 3D Resources 与 NASA VTAD，经减面、贴图压缩与降饱和处理，尺寸经过放大，只用于展示。
                天然卫星优先使用 NASA/JPL/USGS 及 CC 许可的公开全球地图（木卫二/木卫三/木卫四/火卫一/火卫二/土卫二/土卫三/土卫四/土卫五），其余按地质特征程序化生成（木卫一硫磺火山、土卫六橙色霾、土卫一赫歇尔坑、土卫八双色半球、海卫一冰原等），均只用于展示与放大观察，详见纹理署名。
              </li>
              <li>
                <strong>纹理与模型：</strong>{TEXTURE_CREDIT.label}；桌面使用 2k 原图，窄屏（≤ 940px）使用本地打包的 1k 版本，
                且只加载当前场景范围与近看状态所需的纹理；GLB 在选中已建模任务后后台加载、仅在近看特写或地表场景中显示。3D 模型来自 NASA 3D Resources / NASA VTAD（署名见{' '}
                <code>public/models/CREDITS.md</code>），全部随站点本地打包。
              </li>
            </ul>
          </section>

          <section>
            <h3>限制与更新</h3>
            <p>
              本站仅用于展示与科普，不能用于导航、测控或轨道碰撞分析。行星参考轨道来自 J2000 平均轨道根数；
              星历任务的历史轨迹为 Horizons 公开星历的抽样，数据起点晚于发射时会如实标注；近似轨道只生成当前窗口轨迹，
              不含发射以来的完整历史。站点为纯静态页面，GitHub Actions 每 6 小时拉取并校验数据，校验失败则保留上一版。
            </p>
            <p className="about-meta">
              快照 {formatDateTime(Date.parse(manifest.updatedAt))} 北京时间（{manifest.updatedAt}）·
              星历窗口 {formatDate(manifest.window.start)} — {formatDate(manifest.window.end)} · 数据署名：{manifest.attribution.data}
            </p>
          </section>
        </div>

        <footer className="about-foot">
          <span>{manifest.attribution.disclaimer}</span>
          <button type="button" className="btn-primary" onClick={onClose}>
            知道了
          </button>
        </footer>
      </div>
    </div>
  );
}
