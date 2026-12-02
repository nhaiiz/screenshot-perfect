const variantClasses = {
  header: "h-9 w-9 md:h-12 md:w-12",
  "admin-header": "h-8 w-8 md:h-9 md:w-9",
  footer: "h-7 w-7",
} as const;

export interface BrandLogoProps {
  variant?: keyof typeof variantClasses;
  className?: string;
  alt?: string;
}

export function BrandLogo({
  variant = "header",
  className,
  alt = "",
}: BrandLogoProps) {
  const sizeClass = className ?? variantClasses[variant];

  return (
    <img
      src="/brand/orange-logo.webp"
      alt={alt}
      width={48}
      height={48}
      decoding="async"
      draggable={false}
      className={`${sizeClass} shrink-0 select-none object-contain`}
    />
  );
}
