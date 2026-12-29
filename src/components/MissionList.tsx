import { useEffect, useMemo, useRef } from 'react';
import { AU_KM } from '../lib/astro';
import { ALL_CATEGORIES, CATEGORY_META, CATEGORY_ORDER, probeGlyphKind } from '../lib/catalogMeta';
import { bodySystemLabel } from '../lib/bodySystems';
import { formatAU, formatKm } from '../lib/format';
import type { ProbeSnapshot, SortMode } from '../lib/scene';
import type { Mission } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';
import ProbeGlyph from '../views/ProbeGlyph';
import Popover from './Popover';

interface Props {
  missions: Mission[];
  allMissions: Mission[];
  byId: Record<string, ProbeSnapshot>;
  statusChecked: string;
  onPick: (id: string) => void;
  onClearFilters: () => void;
}

const SORT_OPTIONS: Array<{ value: SortMode; label: string }> = [
  { value: 'distance', label: '距地距离' },
  { value: 'launch', label: '发射时间' },
  { value: 'name', label: '名称' },
];

function distancePrimary(km: number): string {
  if (km < 5_000_000) return formatKm(km);
  return formatAU(km / AU_KM);
}

function SortIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path d="M4 3v10M4 13l-2.2-2.2M4 13l2.2-2.2M9 4h4.5M9 8h3.5M9 12h2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function MissionList({
  missions,
  allMissions,
  byId,
  statusChecked,
  onPick,
  onClearFilters,
}: Props) {
  const selectedId = useAppStore((s) => s.selectedId);
  const hoverId = useAppStore((s) => s.hoverId);
  const category = useAppStore((s) => s.category);
  const bodyFilter = useAppStore((s) => s.bodyFilter);
  const setBodyFilter = useAppStore((s) => s.setBodyFilter);
  const query = useAppStore((s) => s.query);
  const sort = useAppStore((s) => s.sort);
  const listOpen = useAppStore((s) => s.listOpen);
  const setCategory = useAppStore((s) => s.setCategory);
  const setQuery = useAppStore((s) => s.setQuery);
  const setSort = useAppStore((s) => s.setSort);
  const setListOpen = useAppStore((s) => s.setListOpen);
  const hoverMission = useAppStore((s) => s.hoverMission);
  const searchRef = useRef<HTMLInputElement>(null);

  const focusTrigger = () => {
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>('.topbar-actions button[aria-controls="mission-list"]')
        ?.focus();
    });
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: allMissions.length };
    for (const m of allMissions) map[m.category] = (map[m.category] ?? 0) + 1;
    return map;
  }, [allMissions]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === 'Escape' && useAppStore.getState().listOpen) {
        setListOpen(false);
        window.requestAnimationFrame(() => {
          document
            .querySelector<HTMLButtonElement>('.topbar-actions button[aria-controls="mission-list"]')
            ?.focus();
        });
        return;
      }
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || typing) return;
      e.preventDefault();
      useAppStore.getState().setListOpen(true);
      window.setTimeout(() => searchRef.current?.focus(), 60);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setListOpen]);

  return (
    <>
      <div
        className={`list-backdrop ${listOpen ? 'is-visible' : ''}`}
        onClick={() => setListOpen(false)}
        aria-hidden="true"
      />
      <aside
        id="mission-list"
        className={`mission-list panel-surface ${listOpen ? 'is-open' : ''}`}
        aria-label="探测器列表"
        aria-hidden={!listOpen}
      >
        <div className="list-head">
          <div className="list-title" title={`状态核验 ${statusChecked}`}>
            <h2>探测器</h2>
            <span className="list-count">
              {missions.length === allMissions.length ? allMissions.length : `${missions.length}/${allMissions.length}`}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn list-close"
            onClick={() => {
              setListOpen(false);
              focusTrigger();
            }}
            aria-label="关闭探测器列表"
            title="关闭"
          >
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="list-search-row">
          <div className="search-box">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M10.4 10.4L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索探测器、目标或机构"
              aria-label="搜索探测器、目标或机构"
              autoComplete="off"
              spellCheck={false}
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
                ×
              </button>
            )}
            <kbd className="search-kbd" aria-hidden="true">/</kbd>
          </div>
          <Popover
            label="排序方式"
            buttonClassName="icon-btn list-sort-btn"
            trigger={<SortIcon />}
          >
            {(close) => (
              <div className="sort-menu" role="menu" aria-label="排序方式">
                {SORT_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sort === o.value}
                    className={sort === o.value ? 'is-active' : ''}
                    onClick={() => {
                      setSort(o.value);
                      close(true);
                    }}
                  >
                    <span>{o.label}</span>
                    {sort === o.value && (
                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                        <path d="M3 8.4l3.1 3.1L13 4.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        </div>

        <div className="filter-chips" role="group" aria-label="按目标类别筛选">
          <button
            type="button"
            className={`chip ${category === ALL_CATEGORIES ? 'is-active' : ''}`}
            aria-pressed={category === ALL_CATEGORIES}
            aria-label={`全部，${counts.all ?? 0} 个任务`}
            title={`全部 ${counts.all ?? 0}`}
            onClick={() => setCategory(ALL_CATEGORIES)}
          >
            全部
          </button>
          {CATEGORY_ORDER.map((cat) => {
            const meta = CATEGORY_META[cat];
            return (
              <button
                key={cat}
                type="button"
                className={`chip ${category === cat ? 'is-active' : ''}`}
                aria-pressed={category === cat}
                aria-label={`${meta.label}，${counts[cat] ?? 0} 个任务`}
                title={`${meta.label} ${counts[cat] ?? 0}`}
                onClick={() => setCategory(cat)}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>

        {bodyFilter && (
          <div className="body-filter-row">
            <span className="body-filter-chip">
              <span>行星系 · {bodySystemLabel(bodyFilter)}</span>
              <button
                type="button"
                className="body-filter-clear"
                aria-label={`清除${bodySystemLabel(bodyFilter)}行星系筛选`}
                title="清除行星系筛选"
                onClick={() => setBodyFilter(null)}
              >
                ×
              </button>
            </span>
          </div>
        )}

        <div className="list-legend" aria-label="图例">
          <span className="legend-item">
            <i className="legend-line" aria-hidden="true" />
            星历
          </span>
          <span className="legend-item">
            <i className="legend-line is-approx" aria-hidden="true" />
            ≈ 近似轨道
          </span>
          <span className="legend-hint">点星图或列表查看详情</span>
        </div>

        <div className="mission-rows" role="list">
          {missions.length === 0 && (
            <div className="list-empty">
              <p>没有符合条件的探测器。</p>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  onClearFilters();
                }}
              >
                清除筛选
              </button>
            </div>
          )}
          {missions.map((m) => {
            const meta = CATEGORY_META[m.category];
            const p = byId[m.id];
            const isSel = m.id === selectedId;
            const isHover = m.id === hoverId;
            const unavailable = !p || !p.available;
            const approx = m.orbitMode === 'approx';
            const fullLabel = `${m.nameZh}，${meta.label}，${approx ? '近似轨道，' : ''}${unavailable ? '该时段无星历' : `距地球 ${distancePrimary(p.distEarthKm)}`}`;
            return (
              <button
                key={m.id}
                type="button"
                role="listitem"
                className={`mission-row ${isSel ? 'is-selected' : ''} ${isHover ? 'is-hover' : ''} ${unavailable ? 'is-unavailable' : ''}`}
                onClick={() => onPick(m.id)}
                onMouseEnter={() => hoverMission(m.id)}
                onMouseLeave={() => {
                  if (useAppStore.getState().hoverId === m.id) hoverMission(null);
                }}
                onFocus={() => hoverMission(m.id)}
                onBlur={() => {
                  if (useAppStore.getState().hoverId === m.id) hoverMission(null);
                }}
                aria-label={fullLabel}
                title={fullLabel}
                aria-current={isSel ? 'true' : undefined}
              >
                <span className="row-main">
                  <ProbeGlyph kind={probeGlyphKind(m)} size={15} className="row-glyph" approx={approx} />
                  {approx && <span className="row-approx" aria-hidden="true">≈</span>}
                  <span className="row-name">{m.nameZh}</span>
                </span>
                <span className="row-metrics">
                  {unavailable ? (
                    <span className="row-na">无星历</span>
                  ) : (
                    <span className="row-dist">{distancePrimary(p.distEarthKm)}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </>
  );
}
