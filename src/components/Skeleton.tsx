// Placeholder shaped like the content, shown only when there is nothing saved to show yet.
export default function Skeleton({ rows = 3, page = false, label = "Loading" }: { rows?: number; page?: boolean; label?: string }) {
  return <div className={page ? "skeleton skeleton-page" : "skeleton"} role="status" aria-label={label}>
    {page && <i className="sk-hero" />}
    {Array.from({ length: rows }, (_, i) => <i key={i} />)}
  </div>;
}
