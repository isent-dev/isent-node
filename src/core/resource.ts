import type { IsentResponse, List, RequestOptions, Result } from "../types/common";
import type { HttpClient, RequestSpec } from "./http";

export abstract class Resource<TThrow extends boolean> {
  constructor(protected readonly http: HttpClient) {}

  protected request<T>(spec: RequestSpec, options?: RequestOptions): Result<T, TThrow> {
    return this.http.request<T>(spec, options) as Result<T, TThrow>;
  }

  // Every item of a paginated list, page by page (`after` = the last id while `hasMore`). Throws an IsentError on failure.
  protected async *paginate<T extends { id: string }>(
    page: (after: string | undefined) => Promise<IsentResponse<List<T>>>,
    after: string | undefined,
  ): AsyncGenerator<T, void, undefined> {
    let cursor = after;
    for (;;) {
      const { data, error } = await page(cursor);
      if (error) throw error;
      for (const item of data.data) yield item;
      const last = data.data[data.data.length - 1];
      if (!data.hasMore || !last) return;
      cursor = last.id;
    }
  }
}
