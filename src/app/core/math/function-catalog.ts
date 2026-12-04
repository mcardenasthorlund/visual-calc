export type MathFunctionGroupId = 'rounding' | 'basic' | 'comparison' | 'logs';

export interface MathFunctionDoc {
  /** Function name as accepted by the expression parser. */
  name: string;
  /** Signature shown in the help panel. */
  signature: string;
  description: string;
  example: string;
  /** Template inserted at the cursor. */
  insert: string;
  /** Text of the template to select after inserting (placeholder argument). */
  select?: string;
  group: MathFunctionGroupId;
}

export interface MathFunctionGroup {
  id: MathFunctionGroupId;
  label: string;
  functions: MathFunctionDoc[];
}

export interface MathConstantDoc {
  name: string;
  description: string;
  example: string;
}

const ROUNDING_FUNCTIONS: MathFunctionDoc[] = [
  {
    name: 'round',
    signature: 'round(x)',
    description: 'Redondea al entero más cercano.',
    example: 'round(3.6) → 4',
    insert: 'round(x)',
    select: 'x',
    group: 'rounding',
  },
  {
    name: 'roundTo',
    signature: 'roundTo(x, decimales)',
    description: 'Redondea a los decimales indicados. Usa 2 para céntimos.',
    example: 'roundTo(1.235, 2) → 1.24',
    insert: 'roundTo(x, 2)',
    select: '2',
    group: 'rounding',
  },
  {
    name: 'ceil',
    signature: 'ceil(x)',
    description: 'Devuelve el entero inmediatamente superior.',
    example: 'ceil(3.1) → 4',
    insert: 'ceil(x)',
    select: 'x',
    group: 'rounding',
  },
  {
    name: 'floor',
    signature: 'floor(x)',
    description: 'Devuelve el entero inmediatamente inferior.',
    example: 'floor(3.9) → 3',
    insert: 'floor(x)',
    select: 'x',
    group: 'rounding',
  },
  {
    name: 'trunc',
    signature: 'trunc(x)',
    description: 'Descarta la parte decimal, redondeando hacia cero.',
    example: 'trunc(-3.9) → -3',
    insert: 'trunc(x)',
    select: 'x',
    group: 'rounding',
  },
];

const BASIC_FUNCTIONS: MathFunctionDoc[] = [
  {
    name: 'abs',
    signature: 'abs(x)',
    description: 'Valor absoluto, siempre positivo o cero.',
    example: 'abs(-8) → 8',
    insert: 'abs(x)',
    select: 'x',
    group: 'basic',
  },
  {
    name: 'sign',
    signature: 'sign(x)',
    description: 'Devuelve −1 si es negativo, 0 si es cero y 1 si es positivo.',
    example: 'sign(-8) → -1',
    insert: 'sign(x)',
    select: 'x',
    group: 'basic',
  },
  {
    name: 'sqrt',
    signature: 'sqrt(x)',
    description: 'Raíz cuadrada. La entrada debe ser mayor o igual que 0.',
    example: 'sqrt(81) → 9',
    insert: 'sqrt(x)',
    select: 'x',
    group: 'basic',
  },
  {
    name: 'pow',
    signature: 'pow(x, y)',
    description: 'Eleva x a y. Equivale al operador x ^ y.',
    example: 'pow(2, 3) → 8',
    insert: 'pow(x, 2)',
    select: '2',
    group: 'basic',
  },
];

const COMPARISON_FUNCTIONS: MathFunctionDoc[] = [
  {
    name: 'min',
    signature: 'min(a, b, ...)',
    description: 'Devuelve el menor de los valores. Admite varios argumentos.',
    example: 'min(12, 8) → 8',
    insert: 'min(x, 0)',
    select: '0',
    group: 'comparison',
  },
  {
    name: 'max',
    signature: 'max(a, b, ...)',
    description: 'Devuelve el mayor de los valores. Admite varios argumentos.',
    example: 'max(12, 8) → 12',
    insert: 'max(x, 0)',
    select: '0',
    group: 'comparison',
  },
];

const LOG_FUNCTIONS: MathFunctionDoc[] = [
  {
    name: 'exp',
    signature: 'exp(x)',
    description: 'Eleva la constante e a x.',
    example: 'exp(0) → 1',
    insert: 'exp(x)',
    select: 'x',
    group: 'logs',
  },
  {
    name: 'ln',
    signature: 'ln(x)',
    description: 'Logaritmo natural. La entrada debe ser mayor que 0.',
    example: 'ln(1) → 0',
    insert: 'ln(x)',
    select: 'x',
    group: 'logs',
  },
  {
    name: 'log',
    signature: 'log(x)',
    description: 'Alias de ln: logaritmo natural.',
    example: 'log(1) → 0',
    insert: 'log(x)',
    select: 'x',
    group: 'logs',
  },
  {
    name: 'log10',
    signature: 'log10(x)',
    description: 'Logaritmo en base 10.',
    example: 'log10(100) → 2',
    insert: 'log10(x)',
    select: 'x',
    group: 'logs',
  },
];

export const MATH_FUNCTION_GROUPS: MathFunctionGroup[] = [
  { id: 'rounding', label: 'Redondeo', functions: ROUNDING_FUNCTIONS },
  { id: 'basic', label: 'Básicas', functions: BASIC_FUNCTIONS },
  { id: 'comparison', label: 'Comparación', functions: COMPARISON_FUNCTIONS },
  { id: 'logs', label: 'Logaritmos y exponenciales', functions: LOG_FUNCTIONS },
];

export const MATH_FUNCTIONS: MathFunctionDoc[] = MATH_FUNCTION_GROUPS.flatMap(
  (group) => group.functions,
);

export const MATH_CONSTANTS: MathConstantDoc[] = [
  {
    name: 'x',
    description: 'Valor de entrada del nodo padre.',
    example: 'x * 1.21',
  },
  {
    name: 'PI',
    description: 'Constante π (3,14159…).',
    example: 'PI * 2',
  },
  {
    name: 'E',
    description: 'Constante de Euler (2,71828…).',
    example: 'E ^ 2',
  },
];
