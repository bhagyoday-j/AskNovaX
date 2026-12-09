export function LoadingScreen({ message = 'Loading…' }) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function SkeletonRows({ rows = 4 }) {
  return (
    <div style={{ display: 'grid', gap: 10, padding: 4 }}>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="skeleton" style={{ height: 16, width: `${90 - index * 8}%` }} />
      ))}
    </div>
  );
}

export function InlineSpinner() {
  return <span className="spinner small" aria-hidden="true" />;
}
