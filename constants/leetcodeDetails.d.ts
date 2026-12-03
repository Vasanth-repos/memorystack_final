export interface PreprocessedLeetCodeDetail {
  /** Problem title */
  t: string;
  /** Difficulty */
  d: 'Easy' | 'Medium' | 'Hard';
  /** Topics */
  tp: string[];
  /** Problem statement */
  st: string;
  /** Examples */
  ex: Array<{ input: string; output: string; explanation?: string }>;
  /** Constraints */
  c: string[];
  /** Python starter code */
  sc: string;
  /** Visible tests */
  vt: Array<{ input: string; expectedOutput: string }>;
  /** Hidden tests */
  ht: Array<{ input: string; expectedOutput: string }>;
  /** Reference solution (Python) */
  sol: string;
  /** Concise explanation */
  exp: string;
}

declare const leetcodeDetails: Record<string, PreprocessedLeetCodeDetail>;
export default leetcodeDetails;
