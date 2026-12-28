interface ToggleChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

/** 文字選項：選取＝白字加底線（不用顏色底） */
export function ToggleChip({ label, active, onClick }: ToggleChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] px-1.5 text-fs-body border-b-2 ${active ? 'border-t1 text-t1 font-black' : 'border-transparent text-text-s'}`}
    >
      {label}
    </button>
  );
}
