import { ROUTES, routeHref } from "../router/useHashRoute";

const NAV_ITEMS = [
  { route: ROUTES.HOME, label: "Home" },
  { route: ROUTES.STUDY, label: "Study" },
  { route: ROUTES.CHAT, label: "Chat" },
  { route: ROUTES.REVISION, label: "Revision" },
  { route: ROUTES.PROGRESS, label: "Progress" },
];

const UPCOMING_ITEMS = [];

const NAV_LINK_CLASSES =
  "rounded-full px-3.5 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset";

function AppNav({ route }) {
  return (
    <nav
      aria-label="Primary"
      className="inline-flex flex-wrap items-center gap-1 rounded-full border border-slate-200/70 bg-surface-subtle/80 p-1 shadow-2xs"
    >
      {NAV_ITEMS.map((item) => {
        const isActive = item.route === route;
        return (
          <a
            key={item.route}
            href={routeHref(item.route)}
            aria-current={isActive ? "page" : undefined}
            className={`${NAV_LINK_CLASSES} ${
              isActive
                ? "bg-accent-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-surface hover:text-slate-900"
            }`}
          >
            {item.label}
          </a>
        );
      })}
      {UPCOMING_ITEMS.map((label) => (
        <span
          key={label}
          title="Coming soon"
          aria-disabled="true"
          className={`${NAV_LINK_CLASSES} cursor-not-allowed select-none text-slate-300`}
        >
          {label}
        </span>
      ))}
    </nav>
  );
}

export default AppNav;
