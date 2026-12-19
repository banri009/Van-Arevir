import React from 'react';
import { motion } from 'motion/react';

interface AppleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}

export const AppleSwitch: React.FC<AppleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`tactical-switch relative inline-flex items-center w-[50px] h-[30px] rounded-full p-[2px] shrink-0 cursor-pointer transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-solid)]/60 ${
        checked
          ? 'bg-[var(--accent-solid)]'
          : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 20 : 0 }}
        whileTap={{ scaleX: 1.12, scaleY: 0.94 }}
        transition={{
          type: 'spring',
          stiffness: 580,
          damping: 34,
          mass: 0.65,
        }}
        className="tactical-switch-thumb block w-[26px] h-[26px] rounded-full bg-white shadow-[0_2px_6px_rgba(15,23,42,0.22)] pointer-events-none"
      />
    </button>
  );
};
