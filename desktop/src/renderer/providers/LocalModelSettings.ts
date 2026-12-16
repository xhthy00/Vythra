import { createContext } from 'react';

export const LocalModelSettings = createContext<(() => void) | null>(null);
