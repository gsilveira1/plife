/** Navigation port of the service plan pages. The routes build it from the router; the tests pass fakes. */
export interface ServicePlansNav {
  listHref: string;
  newHref: string;
  editHref: (id: string) => string;
  toList: () => void;
  toNew: () => void;
  toEdit: (id: string) => void;
}
