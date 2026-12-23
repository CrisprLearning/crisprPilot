import { createContext } from 'react';

// True for the filters inside the More Filters popup: their menus open over the
// popup instead of being cut off by it.
export const FilterPopupContext = createContext(false);
