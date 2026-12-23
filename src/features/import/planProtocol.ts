// Messages between the import screen and its planning worker.
import type { ImportReview, PlanOptions } from '../../core/import';

export interface PlanRequest {
  readonly id: number;
  readonly files: readonly string[];
  readonly opts: PlanOptions;
}

export type PlanResponse =
  | { readonly id: number; readonly ok: true; readonly review: ImportReview; readonly ms: number }
  | { readonly id: number; readonly ok: false; readonly message: string };
