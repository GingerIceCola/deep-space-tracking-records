import { useEffect, useMemo, useRef } from 'react';
import { AU_KM } from '../lib/astro';
import { ALL_CATEGORIES, CATEGORY_META, CATEGORY_ORDER, probeGlyphKind } from '../lib/catalogMeta';
import { formatAU, formatKm } from '../lib/format';
import type { ProbeSnapshot, SortMode } from '../lib/scene';
import type { Mission } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';
import ProbeGlyph from '../views/ProbeGlyph';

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
  { value: 'launch', label: '发射时间（新→旧）' },
  { value: 'name', label: '名称' },
];

function distancePrimary(km: number): string {
  if (km < 5_000_000) return formatKm(km);
  return formatAU(km / AU_KM);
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
  const query = useAppStore((s) => s.query);
  const sort = useAppStore((s) => s.sort);
  const listOpen = useAppStore((s) => s.listOpen);
  const setCategory = useAppStore((s) => s.setCategory);
  const setQuery = useAppStore((s) => s.setQuery);
  const setSort = useAppStore((s) => s.setSort);
  const setListOpen = useAppStore((s) => s.setListOpen);
  const hoverMission = useAppStore((s) => s.hoverMission);
  const searchRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: allMissions.length };
    for (const m of allMissions) map[m.category] = (map[m.category] ?? 0) + 1;
    return map;
  }, [allMissions]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (window.innerWidth <= 940 && !useAppStore.getState().listOpen) {
        useAppStore.getState().setListOpen(true);
        window.setTimeout(() => searchRef.current?.focus(), 60);
      } else {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtersActive = category !== ALL_CATEGORIES || query.trim() !== '';

  return (
    <>
      <div
        className={`list-backdrop ${listOpen ? 'is-visible' : ''}`}
        onClick={() => setListOpen(false)}
        aria-hidden="true"
      />
      <aside id="mission-list" className={`mission-list ${listOpen ? 'is-open' : ''}`} aria-label="探测器列表">
        <div className="list-head">
          <h2>
            探测器 <span className="list-count">{missions.length === allMissions.length ? allMissions.length : `${missions.length}/${allMissions.length}`}</span>
          </h2>
          <button
            type="button"
            className="icon-btn mobile-only"
            onClick={() => setListOpen(false)}
            aria-label="关闭探测器列表"
          >
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="search-box">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
            <path d="M10.4 10.4L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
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

        <div className="filter-chips" role="group" aria-label="按目标类别筛选">
          <button
            type="button"
            className={`chip ${category === ALL_CATEGORIES ? 'is-active' : ''}`}
            aria-pressed={category === ALL_CATEGORIES}
            onClick={() => setCategory(ALL_CATEGORIES)}
          >
            全部 <span className="chip-n">{counts.all ?? 0}</span>
          </button>
          {CATEGORY_ORDER.map((cat) => {
            const meta = CATEGORY_META[cat];
            return (
              <button
                key={cat}
                type="button"
                className={`chip ${category === cat ? 'is-active' : ''}`}
                aria-pressed={category === cat}
                onClick={() => setCategory(cat)}
                title={`只看${meta.label}`}
              >
                {meta.shortLabel} <span className="chip-n">{counts[cat] ?? 0}</span>
              </button>
            );
          })}
        </div>

        <div className="list-toolbar">
          <span className="list-sort-label" id="sort-label">
            排序
          </span>
          <select
            className="sort-select"
            aria-labelledby="sort-label"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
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
                  setListOpen(false);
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
                aria-label={`${m.nameZh}，${meta.label}，${m.orbitMode === 'approx' ? '近似轨道，' : ''}${unavailable ? '该时段无星历' : `距地球 ${distancePrimary(p.distEarthKm)}`}`}
                aria-current={isSel ? 'true' : undefined}
              >
                <span className="row-main">
                  <span className="row-title">
                    <ProbeGlyph kind={probeGlyphKind(m)} size={15} className="row-glyph" approx={m.orbitMode === 'approx'} />
                    <span className="row-name">{m.nameZh}</span>
                    {m.orbitMode === 'approx' && <span className="row-tag is-approx">近似</span>}
                    {m.status === 'surface' && <span className="row-tag">表面</span>}
                  </span>
                  <span className="row-sub">{m.targetZh}</span>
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

        <div className="list-foot" title={`状态核验 ${statusChecked}`}>
          <span className="list-foot-meta">NASA/JPL Horizons · 近似轨道已标注</span>
          {filtersActive && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                onClearFilters();
              }}
            >
              重置筛选
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
