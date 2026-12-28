interface ToggleChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

/** 選項：選到的黑底白字（深色模式反過來），圓角 10，高 44 */
export function ToggleChip({ label, active, onClick }: ToggleChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[44px] px-4 rounded-ctl text-fs-body ${active ? 'bg-sel-bg text-sel-fg font-black' : 'bg-page text-t1'}`}
    >
      {label}
    </button>
  );
}
