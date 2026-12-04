import Link from "next/link";
import type { MouseEventHandler } from "react";

type LogoProps = {
  size?: number;
  iconBg?: string;
  iconColor?: string;
  textColor?: string;
  textSize?: string;
  className?: string;
  showText?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};

export default function Logo({
  size = 32,
  iconBg = "#4F46E5",
  iconColor = "#FFFFFF",
  textColor = "text-gray-900",
  textSize = "text-lg",
  className = "",
  showText = true,
  onClick,
}: LogoProps) {
  return (
    <Link href="/" onClick={onClick} className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="Brand logo"
      >
        <rect
          width="40"
          height="40"
          rx="8"
          fill={iconBg}
        />

        <path
          d="M12 26L20 12L28 26H12Z"
          fill={iconColor}
        />
      </svg>

      {showText && (
        <span className={`${textSize} font-semibold ${textColor}`}>
          Brand
        </span>
      )}
    </Link>
  );
}
