interface FormFieldProps {
  label: string;
  type?: 'text' | 'number' | 'password' | 'email';
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}

/** 輸入欄：只有底線，沒有框；標籤在上面（13px 以上） */
export function FormField({ label, type = 'text', value, onChange, placeholder }: FormFieldProps) {
  return (
    <label className="block">
      <span className="block text-fs-note text-text-s mb-1">{label}</span>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent border-b border-hair-strong px-1 py-3 min-h-[44px] text-fs-body text-t1 outline-none focus:border-t1 placeholder:text-text-s"
      />
    </label>
  );
}
