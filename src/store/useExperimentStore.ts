import { create } from 'zustand';

export interface ActivePlotInfo {
  id: number;
  position: number;
  block_number: number;
  treatment_number: number;
  treatment_name: string;
  grid_row: number;
  grid_col: number;
}

interface ExperimentState {
  currentExperimentId: number | null;
  currentExperimentName: string | null;
  activePlotId: number | null;
  activePlotInfo: ActivePlotInfo | null;

  startExperiment: (id: number, name: string) => void;
  setActivePlot: (plot: ActivePlotInfo | null) => void;
}

export const useExperimentStore = create<ExperimentState>((set) => ({
  currentExperimentId: null,
  currentExperimentName: null,
  activePlotId: null,
  activePlotInfo: null,

  startExperiment: (id, name) =>
    set({
      currentExperimentId: id,
      currentExperimentName: name,
    }),

  setActivePlot: (plot) =>
    set({
      activePlotId: plot ? plot.id : null,
      activePlotInfo: plot,
    }),
}));
