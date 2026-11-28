export function Brand({ className }: { className?: string }) {
  return (
    <span className={className ? `brand ${className}` : 'brand'}>
      <span className="brand-mark" aria-hidden="true">
        <svg className="icon" viewBox="0 0 24 24">
          <path d="M6 3h9l3 3v15H6zM14 3v4h4M9 11h6m-6 4h6m-6 3h4" />
        </svg>
      </span>
      ResiBilis
    </span>
  );
}
