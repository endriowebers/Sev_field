import croquiExp1 from './Croqui_soja_exe_1.json';
import croquiExp2 from './Croqui_Soja_ex2.json';

export interface BuiltInCroquiItem {
  key: string;
  name: string;
  label: string;
  data: any;
}

export const BUILTIN_CROQUIS: BuiltInCroquiItem[] = [
  {
    key: 'soja_exe_1',
    name: 'soja_exe_1',
    label: 'Exp. 1 — soja_exe_1',
    data: croquiExp1,
  },
  {
    key: 'Soja_ex2',
    name: 'Soja_ex2',
    label: 'Exp. 2 — Soja_ex2',
    data: croquiExp2,
  },
];
