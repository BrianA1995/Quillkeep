import { imgUrl } from '../api.js';

// AI (or pasted JSON) changes waiting for approval: one block per card, with a
// tick box for the whole block and for each change in it. Used by the AI panel
// and the review window.

// Everything ticked to start with.
export const selectEverything = (proposals) =>
  Object.fromEntries(proposals.map((p) => [p.id, new Set(['all', 'summary', ...(p.changes || []).map((_, i) => i)])]));

// Ticked boxes -> what ai:apply expects (proposal id -> change indexes).
export function toSelection(proposals, sel) {
  const out = {};
  for (const p of proposals) {
    const s = sel[p.id];
    if (s && s.has('all')) out[p.id] = [...s].filter((x) => x !== 'all');
  }
  return out;
}

const show = (v) => (Array.isArray(v) ? v.join(', ') : v);

function Proposal({ p, sel, setSel, disabled }) {
  const isOn = (i) => sel?.has(i);
  const flip = (i) => {
    const n = new Set(sel);
    n.has(i) ? n.delete(i) : n.add(i);
    setSel(n);
  };
  const head =
    p.type === 'create' ? <>✨ New {p.categoryIcon} <strong>{p.name}</strong> <span className="meta">in {p.categoryName}</span></>
    : p.type === 'update' ? <>✎ Update {p.categoryIcon} <strong>{p.name}</strong></>
    : p.type === 'group' ? <>✎ {p.categoryIcon} {p.name}: <strong>{p.groupName}</strong></>
    : p.type === 'image' ? <>🖼 Describe a picture of <strong>{p.name}</strong>{p.label && <span className="meta"> ({p.label})</span>}</>
    : <>🔗 <strong>{p.fromName}</strong> → <strong>{p.toName}</strong>{p.role && <span className="meta"> as {p.role}</span>}</>;
  return (
    <div className="proposal">
      <label className="proposal-head">
        <input type="checkbox" disabled={disabled} checked={isOn('all')} onChange={() => flip('all')} />
        <span>{head}</span>
      </label>
      {p.type === 'image' && isOn('all') && (
        <div className="proposal-changes proposal-image">
          <img src={imgUrl(p.thumb)} alt="" />
          <span>
            {p.description}
            {p.tags?.length > 0 && <span className="meta"> · {p.tags.join(', ')}</span>}
          </span>
        </div>
      )}
      {p.changes && isOn('all') && (
        <div className="proposal-changes">
          {p.type === 'create' && p.summary && <div className="change"><span className="meta">Summary:</span> {p.summary}</div>}
          {p.type === 'update' && p.summary && (
            <label className="change">
              <input type="checkbox" disabled={disabled} checked={isOn('summary')} onChange={() => flip('summary')} />
              <span><span className="meta">Summary:</span> {p.summary}</span>
            </label>
          )}
          {p.changes.map((c, i) => (
            <label key={i} className="change">
              <input type="checkbox" disabled={disabled} checked={isOn(i)} onChange={() => flip(i)} />
              <span>
                <span className="meta">{c.sectionTitle} › {c.label}:</span>{' '}
                {c.before ? <><s className="before">{show(c.before)}</s> → </> : null}
                {show(c.value)}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProposalList({ proposals, sel, onSel, disabled }) {
  return (
    <div className="proposals">
      {proposals.map((p) => (
        <Proposal key={p.id} p={p} sel={sel[p.id]} setSel={(s) => onSel({ ...sel, [p.id]: s })} disabled={disabled} />
      ))}
    </div>
  );
}
