import { cutList, gatherPages, LIST_ROWS_MAX } from "./pages";

const SIZE = 200;
const server = (total: number) => {
  const asked: number[] = [];
  let open = 0;
  let mostOpen = 0;
  const read = async (page = 1) => {
    asked.push(page);
    mostOpen = Math.max(mostOpen, ++open);
    await Promise.resolve();
    open -= 1;
    const start = (page - 1) * SIZE;
    const count = Math.max(0, Math.min(SIZE, total - start));
    const items = Array.from({ length: count }, (_, i) => ({ id: `row-${start + i}` }));
    return { items, total, page, pageSize: SIZE };
  };
  return { read, asked, mostOpen: () => mostOpen };
};

describe("gatherPages", () => {
  it("asks once for a short list and passes other answers through", async () => {
    const { read, asked } = server(SIZE);
    expect((await gatherPages(read)).items).toHaveLength(SIZE);
    expect(asked).toEqual([1]);
    await expect(gatherPages(() => Promise.resolve("text"))).resolves.toBe("text");
  });

  it("loads every page in order, a few at a time", async () => {
    const { read, asked, mostOpen } = server(1601);
    const list = await gatherPages(read);
    expect(list.items.map((row) => row.id)).toEqual(
      Array.from({ length: 1601 }, (_, i) => `row-${i}`),
    );
    expect(asked).toHaveLength(9);
    expect(mostOpen()).toBeLessThanOrEqual(4);
    expect(cutList(list)).toBeNull();
  });

  it("stops at the limit and says what is missing", async () => {
    const { read, asked } = server(9600);
    const list = await gatherPages(read);
    expect(asked).toHaveLength(LIST_ROWS_MAX / SIZE);
    expect(cutList(list)).toEqual({ shown: LIST_ROWS_MAX, total: 9600 });
  });

  it("leaves no row out where every row counts", async () => {
    const list = await gatherPages(server(9600).read, true);
    expect(list.items).toHaveLength(9600);
    expect(cutList(list)).toBeNull();
  });

  it("shows a row once when it moved to the next page meanwhile", async () => {
    const list = await gatherPages((page = 1) =>
      Promise.resolve({
        items: page === 1 ? [{ id: "a" }, { id: "b" }] : [{ id: "b" }, { id: "c" }],
        total: 4,
        page,
        pageSize: 2,
      }),
    );
    expect(list.items.map((row) => row.id)).toEqual(["a", "b", "c"]);
  });

  it("fails as a whole when one page fails, so no part passes for the whole", async () => {
    const { read } = server(600);
    await expect(
      gatherPages((page) => (page === 3 ? Promise.reject(new Error("down")) : read(page))),
    ).rejects.toThrow("down");
  });
});
