import { Activity, Bike, Dumbbell, Footprints, LucideProps, Mountain, Rows4, Waves } from "lucide-react";

const ICONS: Record<string, typeof Activity> = { schwimmen: Waves, laufen: Footprints, radfahren: Bike, rudern: Rows4, wandern: Mountain, gehen: Footprints, kraft: Dumbbell };

export function SportIcon({ id, ...props }: { id: string } & LucideProps) {
  const Icon = ICONS[id] ?? Activity;
  return <Icon size={15} {...props} />;
}
