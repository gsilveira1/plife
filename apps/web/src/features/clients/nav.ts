/** Pages of other features about one client. The clients slice links to them by path only. */
export type ClientSection = 'sheets' | 'sessions' | 'progress' | 'anamneses' | 'assessments';

/** Navigation port of the pages. The routes build it from the router; the tests pass fakes. */
export interface ClientsNav {
  listHref: string;
  newHref: string;
  detailHref: (id: string) => string;
  editHref: (id: string) => string;
  sectionHref: (id: string, section: ClientSection) => string;
  toList: () => void;
  toNew: () => void;
  toDetail: (id: string) => void;
  toEdit: (id: string) => void;
  toSection: (id: string, section: ClientSection) => void;
}
