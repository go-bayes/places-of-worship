// a read of every page of a paged backend query (round 5 repair): the signed-in
// map reads its released places a page at a time, as one unpaged read stops
// answering once a few thousand places are released. pure: no page or map
// globals, so the kit's scale test reads through this same function
const MAX_PAGES = 1000;

/**
 * @param {(kind: "query", path: string, args: object) => Promise<any>} call
 * @param {string} path the query, called with { cursor, pageSize }
 * @param {string} field the field of each page that holds its rows
 * @param {number} [pageSize]
 * @returns {Promise<any[]>}
 */
export async function readAllPages(call, path, field, pageSize = 500) {
  /** @type {any[]} */
  const rows = [];
  /** @type {string | null} */
  let cursor = null;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const page = await call("query", path, { cursor, pageSize });
    rows.push(...((page && page[field]) || []));
    if (!page || page.is_done || !page.continue_cursor) return rows;
    cursor = page.continue_cursor;
  }
  throw new Error(`${path} still had more after ${MAX_PAGES} pages`);
}
