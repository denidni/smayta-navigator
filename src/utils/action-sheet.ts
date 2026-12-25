export type ActionSheetRequest = {
    title?: string;
    message?: string;
    options: string[];
    cancelButtonIndex?: number;
    destructiveButtonIndex?: number;
    onSelect?: (index: number) => void;
};

type Listener = (request: ActionSheetRequest) => void;
let listener: Listener | null = null;

/** Quien enseña la lista en Android (ActionSheetHost). Devuelve cómo dejar de hacerlo. */
export function onActionSheet(next: Listener) {
    listener = next;
    return () => {
        if (listener === next) listener = null;
    };
}

export const openActionSheet = (request: ActionSheetRequest) => listener?.(request);
