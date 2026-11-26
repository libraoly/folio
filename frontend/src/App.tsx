import { css } from "styled-system/css";

export default function App() {
  return (
    <div
      class={css({
        minH: "screen",
        bg: "bg.canvas",
        color: "fg.default",
        fontFamily: "body",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "xl",
      })}
    >
      Folio
    </div>
  );
}
