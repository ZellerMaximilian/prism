import { CalendarRange, CheckSquare, CircleHelp, House, DatabaseBackup, Dumbbell, GraduationCap, Hash, History, LibraryBig, ListTree, Network, Settings } from "lucide-react";
import { BackupView } from "./Backup";
import { CalendarView } from "./Calendar";
import { CardsView } from "./Cards";
import { LearnDashboard, ReviewView } from "./Learn";
import { TasksView } from "./Tasks";
import { GraphView } from "./Graph";
import { SettingsView } from "./Settings";
import { HelpView } from "./Help";
import { StartView } from "./Start";
import { SubjectView } from "./Subject";
import { TagView } from "./TagView";
import { TrainingView } from "./Training";
import { VersionsView } from "./Versions";
import { tx } from "../lib/i18n";

/** Built-in views, opened as tabs with "prism:<name>[/<arg>]" paths. */
export function ViewHost({ path }: { path: string }) {
  const [name, ...rest] = path.slice("prism:".length).split("/");
  const arg = rest.join("/");
  switch (name) {
    case "lernen":
      return <LearnDashboard />;
    case "abfrage":
      return <ReviewView deck={arg} />;
    case "start":
      return <StartView />;
    case "hilfe":
      return <HelpView />;
    case "fach":
      return <SubjectView key={arg} folder={arg} />;
    case "karten":
      return <CardsView key={arg} deck={arg} />;
    case "aufgaben":
      return <TasksView />;
    case "kalender":
      return <CalendarView />;
    case "graph":
      return <GraphView />;
    case "training":
      return <TrainingView />;
    case "tag":
      return <TagView tag={arg} />;
    case "einstellungen":
      return <SettingsView />;
    case "backup":
      return <BackupView />;
    case "versionen":
      return <VersionsView key={arg} path={arg} />;
    default:
      return <div className="view">{tx("Unbekannte Ansicht")}</div>;
  }
}

export function viewMeta(path: string) {
  const [name, ...rest] = path.slice("prism:".length).split("/");
  const arg = rest.join("/");
  switch (name) {
    case "lernen":
      return { label: tx("Lernen"), Icon: GraduationCap };
    case "abfrage":
      return { label: arg ? tx`Lernen · ${arg.split("/").pop()!.replace(/\.md$/, "")}` : tx("Lernen · alle"), Icon: GraduationCap };
    case "start":
      return { label: "Start", Icon: House };
    case "hilfe":
      return { label: tx("Hilfe & Tipps"), Icon: CircleHelp };
    case "fach":
      return { label: arg ? arg.split("/").pop()! : tx("Fächer"), Icon: LibraryBig };
    case "karten":
      return { label: arg ? tx`Karten · ${arg.split("/").pop()!.replace(/\.md$/, "")}` : tx("Karteikarten"), Icon: ListTree };
    case "aufgaben":
      return { label: tx("Aufgaben"), Icon: CheckSquare };
    case "kalender":
      return { label: tx("Kalender"), Icon: CalendarRange };
    case "graph":
      return { label: "Graph", Icon: Network };
    case "training":
      return { label: "Training", Icon: Dumbbell };
    case "tag":
      return { label: `#${arg}`, Icon: Hash };
    case "einstellungen":
      return { label: tx("Einstellungen"), Icon: Settings };
    case "backup":
      return { label: "Backup", Icon: DatabaseBackup };
    case "versionen":
      return { label: tx`Versionen · ${arg.split("/").pop()!.replace(/\.md$/, "")}`, Icon: History };
    default:
      return { label: name, Icon: Hash };
  }
}
