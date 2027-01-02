/** `numeric` acepta el decimal como texto; los tipos generados solo admiten `number`. */
export const numericText = (text: string) => text as unknown as number;
