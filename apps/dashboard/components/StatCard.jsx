export default function StatCard({ label, value, meta, tone }) {
  return (
    <div className={`stat ${tone || ''}`}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {meta ? <span className="meta">{meta}</span> : null}
    </div>
  );
}
