import { useMemo } from "react";
import { parsePlan } from "../../training/plan";
import { parseWorkouts } from "../../training/workouts";
import { useVault } from "../common";

/** Workouts and weekly plan from all notes. */
export function useTraining() {
  const { notes, loaded } = useVault();
  return useMemo(() => ({ ...parseWorkouts(notes), plan: parsePlan(notes), notes, loaded }), [notes, loaded]);
}
