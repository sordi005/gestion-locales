## ADDED Requirements

### Requirement: Entrada "Instalar la app" en el marco
El `AppShell` del local (`/l/[locationId]`) y el del área de organización (`/org/[orgId]`) SHALL ofrecer la entrada "Instalar la app" junto a "Cerrar sesión", en el menú lateral de PC y en la navegación de celular, que abre un diálogo con la ayuda de instalación de `pwa-install` según el dispositivo. La entrada MUST NOT aparecer cuando la app ya corre instalada (`display-mode: standalone` o `navigator.standalone`), ni en el marco de `/admin` ni en `/login`. La entrada MUST poder usarse solo con teclado en PC, y el diálogo MUST cerrarse con `Escape` devolviendo el foco a la entrada. La entrada MUST NOT agregar datos al modelo del marco que cruza del servidor al cliente.

#### Scenario: Abrir la ayuda desde el marco en PC
- **WHEN** `employee.norte@demo.test` abre el inicio de su local en el proyecto `desktop-keyboard` y elige "Instalar la app"
- **THEN** se abre un diálogo titulado "Instalar Vendí" con la ayuda que corresponde a su navegador

#### Scenario: Abrir la ayuda desde el celular
- **WHEN** la misma persona abre el inicio de su local en el proyecto `mobile` y elige "Instalar la app"
- **THEN** se abre el mismo diálogo, usable con una mano

#### Scenario: App ya instalada
- **WHEN** el marco se dibuja con la app corriendo en modo `standalone`
- **THEN** la entrada "Instalar la app" no aparece

#### Scenario: Cerrar el diálogo con teclado
- **WHEN** en `desktop-keyboard` el diálogo está abierto y se presiona `Escape`
- **THEN** el diálogo se cierra y el foco vuelve a "Instalar la app"
