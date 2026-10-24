import { configureStore } from "@reduxjs/toolkit";
import runsReducer from "./runsSlice.js";

export const store = configureStore({
  reducer: {
    runs: runsReducer,
  },
});
