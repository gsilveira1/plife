/** Navigation port of the pages. The routes build it from the router; the tests pass fakes. */
export interface ClientsNav {
  listHref: string;
  newHref: string;
  detailHref: (id: string) => string;
  editHref: (id: string) => string;
  toList: () => void;
  toNew: () => void;
  toDetail: (id: string) => void;
  toEdit: (id: string) => void;
}
