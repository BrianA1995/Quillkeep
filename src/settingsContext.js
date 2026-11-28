import { createContext, useContext } from 'react';

// The current settings (as the UI may see them), for components deep in the tree.
export const SettingsContext = createContext({});
export const useSettings = () => useContext(SettingsContext) || {};
