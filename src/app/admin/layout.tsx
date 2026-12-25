import { TagAlerts } from "./tag-alerts";

/** Wraps every back office page. It checks nothing: each page, action and route checks who is asking itself. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="back-office contents">
      {children}
      <TagAlerts />
    </div>
  );
}
