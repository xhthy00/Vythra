interface MarkProps {
  size: number;
  className?: string;
}

export default function VythraMark({ size, className }: MarkProps) {
  return <img src="symbol-transparent.svg" alt="" draggable={false} width={size} height={size} className={className} />;
}
