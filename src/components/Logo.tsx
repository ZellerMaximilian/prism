/** The mark without its background, e.g. next to the vault name. The app icon is src-tauri/app-icon.svg. */
export const PrismMark = ({ size = 18 }: { size?: number }) => <img src={`${import.meta.env.BASE_URL}prism-mark.svg`} alt="" width={size} height={size} draggable={false} className="prism-mark" />;
