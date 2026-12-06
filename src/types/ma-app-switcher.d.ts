import type { DetailedHTMLProps, HTMLAttributes } from "react";

/** <ma-app-switcher> from the Automation Dashboard (script in index.html). */
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "ma-app-switcher": DetailedHTMLProps<
        HTMLAttributes<HTMLElement>,
        HTMLElement
      >;
    }
  }
}
