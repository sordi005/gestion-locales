# pos-sale-screen Specification

## Purpose
Define la pantalla de venta (`/l/[locationId]/vender`): quién entra, la caja abierta que exige, cómo entran los productos (código, nombre, peso, sin precio, desactivado, ítem manual), los cambios de líneas, el teclado de la PC, la conexión a la vista y el uso en el celular.
## Requirements
### Requirement: Acceso a la pantalla de venta
`/l/[locationId]/vender` SHALL ser una página para los tres roles que llama a `requireLocationContext` por su cuenta (un local ajeno, inexistente o mal formado da el mismo 404). Al cliente SHALL cruzar solo el id de la persona, la organización y el local, el rol y la caja abierta (`id` y hora de apertura); MUST NOT cruzar costos, montos de la caja ni el contexto completo. Con la organización suspendida MUST mostrar que no se pueden cargar ventas y MUST NOT montar el escáner ni el carrito. El segmento MUST NOT tener `loading.tsx`.

#### Scenario: Los tres roles entran
- **WHEN** el `owner`, el `manager` y el `employee` de Norte abren `/l/<local de Norte>/vender`
- **THEN** los tres ven la pantalla de venta

#### Scenario: Local de otro comercio
- **WHEN** el `employee` de Norte abre `/vender` de un local de Sur
- **THEN** recibe un 404

#### Scenario: Organización suspendida
- **WHEN** se abre la pantalla de un comercio `suspended`
- **THEN** se ve el aviso, no hay campo de código ni botón "Cobrar"

### Requirement: Vender exige una caja abierta
Sin una sesión de caja `open` en el local, la pantalla SHALL mostrar "No hay una caja abierta en este local" en lugar de la venta (RN-VT-06). Si la sección `caja` está construida en el registro, MUST ofrecer el botón "Abrir la caja" hacia ella; si no, MUST decir que la apertura todavía no está disponible, sin ningún link roto. Con caja abierta SHALL mostrar desde qué hora, en la hora del local. Al volver a la pestaña después de más de 60 segundos oculta, MUST volver a leer la caja. Un carrito guardado MUST conservarse aunque la caja se cierre.

#### Scenario: Sin caja y sin la pantalla de caja
- **WHEN** se abre la pantalla en un local sin caja abierta y `caja` no está construida
- **THEN** se ve el panel sin ningún link a `/caja`

#### Scenario: Sin caja y con la pantalla de caja
- **WHEN** lo mismo, con `caja` construida
- **THEN** "Abrir la caja" lleva a `/l/<id>/caja`

#### Scenario: Cerraron la caja desde otro aparato
- **WHEN** hay 3 productos cargados, otra persona cierra la caja y la pestaña vuelve a verse después de 2 minutos
- **THEN** se ve el panel sin caja, y al abrirse otra caja la venta sigue con sus 3 productos

### Requirement: Cada lectura se agrega a la venta
Un código leído con la cámara, el lector o tipeado SHALL resolverse primero en la caché y después en la base. Un producto activo con precio y por unidad MUST agregarse sin ninguna pregunta, con `scanQuantity` para el `N*`, y su línea MUST quedar seleccionada. Escanearlo otra vez MUST sumar a la misma línea (RN-VT-03). Ninguna lectura MUST perderse porque otra esté en curso: lo que necesita una respuesta del cajero SHALL ponerse en cola y mostrarse de a uno, en orden. La consulta a la base MUST cortarse a los 4 segundos y tratarse como código desconocido. Con una hoja o un diálogo abierto, el escáner MUST estar deshabilitado.

#### Scenario: Reescaneo
- **WHEN** se escanea dos veces el mismo producto de $ 1.500,00
- **THEN** hay una línea con cantidad 2 y total $ 3.000,00

#### Scenario: Varias unidades
- **WHEN** se tipea `3*` y se escanea un producto por unidad
- **THEN** la línea queda con cantidad 3

#### Scenario: Lecturas seguidas con una consulta lenta
- **WHEN** se escanea A, que no está en la caché, y enseguida B, que sí está
- **THEN** B entra en el momento y A entra o abre su hoja cuando responde la base

#### Scenario: Dos códigos desconocidos seguidos
- **WHEN** se escanean dos códigos que no existen antes de que responda la base
- **THEN** se abre la hoja del primero y, al cerrarla, la del segundo

#### Scenario: La base no contesta
- **WHEN** la consulta de un código no responde en 4 segundos
- **THEN** se trata como desconocido y la venta puede seguir

### Requirement: Un código desconocido nunca frena la venta
Un código que no está en el comercio SHALL abrir `<QuickCreateProduct/>` con `origin="sale"` y "Vender como ítem manual" (RN-VT-05). Al crear el producto, MUST agregarse a la venta con la cantidad del `N*` original. Si elige ítem manual, MUST abrirse ese diálogo conservando la cantidad. Cancelar MUST dejar el carrito como estaba.

#### Scenario: Alta desde la venta
- **WHEN** se tipea `3*`, se escanea un código desconocido y se lo carga a $ 900,00
- **THEN** la venta suma una línea de 3 unidades por $ 2.700,00

#### Scenario: Ítem manual desde un código desconocido
- **WHEN** se elige "Vender como ítem manual" y se carga "Encendedor" a $ 800,00
- **THEN** la venta suma una línea manual y no se crea ningún producto

### Requirement: Producto sin precio en la venta
Un producto con precio `NULL` o $ 0 SHALL abrir la hoja "Poné el precio" (RN-PC-01), para cualquier rol. Si el precio se guardó, la línea MUST entrar con ese precio y `priceSource: "set_at_sale"`. Si otra persona lo había puesto antes, MUST entrar con el precio del catálogo y un aviso. Si no se pudo guardar, MUST poder venderse igual con el precio escrito, `set_at_sale` y el aviso de que no quedó guardado. MUST ofrecerse también el ítem manual. Escanearlo otra vez en la misma venta MUST NOT volver a pedir el precio.

#### Scenario: El empleado pone el precio
- **WHEN** el `employee` escanea un producto sin precio y guarda $ 1.200,00
- **THEN** la línea entra a $ 1.200,00 y el próximo escaneo en otra venta ya lo trae con precio

#### Scenario: No se pudo guardar el precio
- **WHEN** el guardado falla y el cajero elige vender igual a $ 1.200,00
- **THEN** la línea entra a $ 1.200,00 con `set_at_sale` y se avisa que el precio no quedó guardado

#### Scenario: Otra persona llegó antes
- **WHEN** al guardar $ 1.200,00 el producto ya tiene $ 1.300,00
- **THEN** la línea entra a $ 1.300,00 con `catalog` y un aviso

### Requirement: Productos por peso
Un producto `kg` SHALL pedir el peso en kilos, con hasta 3 decimales y coma o punto, y mostrar su equivalente en gramos y el total mientras se escribe (RN-CA-10). Un peso de 20 kg o más MUST pedir confirmación. Si el producto ya está en la venta, el peso nuevo MUST sumarse a su línea, también con `N*` (que se ignora). `+` y `-` sobre una línea por peso MUST abrir la edición del peso. Un producto por peso y sin precio MUST pedir primero el precio por kilo.

#### Scenario: Fiambre
- **WHEN** se elige "Queso de máquina" a $ 11.000,00 por kilo y se escribe `0,250`
- **THEN** se lee "250 g" y $ 2.750,00, y la línea entra con ese total

#### Scenario: Escribieron gramos
- **WHEN** se escribe `250`
- **THEN** se pide confirmar 250 kg antes de agregar

#### Scenario: Peso inválido
- **WHEN** se escribe `0`, queda vacío o se escriben 4 decimales
- **THEN** no se agrega nada y el campo dice qué corregir

### Requirement: Producto desactivado en la venta
Un producto inactivo MUST NOT entrar como línea de producto. La pantalla SHALL avisar que está desactivado y ofrecer venderlo como ítem manual, con el nombre ya puesto y editable. Si se vende por unidad, el precio MUST venir puesto y ser editable; si es `kg`, el importe MUST quedar vacío para que el cajero escriba cuánto sale (el del catálogo es por kilo).

#### Scenario: Escanean un desactivado
- **WHEN** se escanea un producto inactivo con precio $ 1.000,00 y se acepta el ítem manual
- **THEN** la venta suma una línea manual con su nombre a $ 1.000,00

#### Scenario: Desactivado que se vende por peso
- **WHEN** se elige vender como ítem manual un producto `kg` inactivo a $ 9.000,00 por kilo
- **THEN** la descripción trae su nombre, el importe está vacío y no se puede agregar sin escribirlo

### Requirement: Buscar por nombre
`F2` o el botón "Buscar" SHALL abrir una búsqueda sobre la caché, sin pedidos al servidor, que muestra nombre, marca y precio. `↑`/`↓` MUST mover la selección y `Enter` agregar el producto elegido por el mismo camino que un escaneo. `Enter` MUST usar el texto que hay en el campo en ese momento, aunque la lista todavía no se haya redibujado. Sin resultados, MUST decirlo y ofrecer el ítem manual.

#### Scenario: Agregar solo con teclado
- **WHEN** se toca `F2`, se escribe "alfajor", se baja una vez y se toca `Enter`
- **THEN** el segundo resultado queda en la venta y el diálogo se cierra

#### Scenario: El lector escribe en la búsqueda
- **WHEN** con la búsqueda abierta el lector manda un código del catálogo con su `Enter`
- **THEN** se agrega ese producto y no el primero de una lista anterior

### Requirement: Ítem manual
`F8` o el botón "Ítem manual" SHALL pedir una descripción (1 a 120 caracteres) y un importe mayor a $ 0, y agregar una línea sin producto ni stock (RN-VT-04). Dos ítems iguales MUST quedar en dos líneas. Una ráfaga del lector con este diálogo o el del peso abierto MUST descartarse sin cambiar lo escrito ni enviar el formulario.

#### Scenario: Fotocopias
- **WHEN** se carga "Fotocopias" a $ 300,00
- **THEN** la venta suma una línea "Fotocopias" de $ 300,00

#### Scenario: Lectura con el diálogo abierto
- **WHEN** se escribió el importe y el lector lee un código
- **THEN** el importe no cambia y el diálogo sigue abierto

### Requirement: Cambiar y quitar líneas
Cada línea SHALL mostrar descripción, cantidad, precio unitario y total, y tener controles para sumar, restar, escribir la cantidad y quitar, usables con mouse, dedo o teclado. Restar la última unidad MUST preguntar antes de quitar. Quitar con su botón o con `Supr` MUST hacerse sin preguntar y avisar qué se quitó. El total de la venta MUST verse siempre y salir de `cartTotals`. Los precios de las líneas MUST NOT poder editarse (PQ-11) ni cambiar cuando cambia el catálogo (RN-PC-06).

#### Scenario: Restar la última unidad
- **WHEN** una línea tiene cantidad 1 y se toca `-`
- **THEN** se pregunta "¿Quitar <producto> de la venta?"; `Enter` la quita y `Esc` la deja

#### Scenario: Cambia el precio del catálogo
- **WHEN** un producto entró a $ 1.500,00 y la caché recibe $ 1.600,00
- **THEN** la línea sigue a $ 1.500,00, también si se suma otra unidad

### Requirement: Teclado en la PC
La pantalla SHALL poder usarse entera sin mouse con los atajos de `HOTKEYS` (US-020, US-092). Con puntero de precisión, el foco MUST estar en el campo del código al abrir y volver a él después de cada acción o diálogo; con puntero táctil MUST NOT enfocarse solo. Con el foco en el campo del código MUST correr todos los atajos, salvo `Supr` si tiene texto; en otro campo de texto, solo `F2`, `F8` y `F9`; con un diálogo abierto, ninguno. `?` MUST mostrar los atajos que funcionan. Una tecla que no es un atajo MUST NOT bloquearse.

#### Scenario: Venta sin mouse
- **WHEN** en la PC se cargan 3 productos por código, se ajusta una cantidad, se quita una línea y se toca `F9`, solo con teclado
- **THEN** el total es el esperado en cada paso

#### Scenario: Sumar con el foco en el campo
- **WHEN** el foco está en el campo del código y se toca `+`
- **THEN** sube la cantidad de la línea seleccionada y el campo no recibe el signo

#### Scenario: El celular no abre el teclado solo
- **WHEN** se abre la pantalla o se agrega un producto con puntero táctil
- **THEN** el campo del código no toma el foco

### Requirement: Cancelar la venta
`Esc` o "Cancelar venta" con líneas cargadas SHALL pedir confirmación con el foco en "Seguir con la venta". Al confirmar MUST quedar un carrito vacío con un `id` nuevo. Con el carrito vacío `Esc` MUST NOT hacer nada.

#### Scenario: Cancelar con confirmación
- **WHEN** hay 2 líneas, se toca `Esc` y se confirma
- **THEN** el carrito queda vacío y su `id` es otro

### Requirement: Pasar al cobro
"Cobrar" (`F9`) SHALL controlar el carrito con `checkCartForCheckout` y pasar a la fase de cobro de la misma pantalla, sin navegar. Con el carrito vacío o con total $ 0 MUST decir por qué no se puede. Mientras el cobro no exista, MUST avisar "El cobro todavía no está disponible" y MUST NOT cambiar el carrito, su `id` ni registrar nada.

#### Scenario: Carrito vacío
- **WHEN** se toca `F9` sin líneas
- **THEN** se avisa que la venta no tiene productos

#### Scenario: Antes de C-20
- **WHEN** se toca "Cobrar" con 2 líneas
- **THEN** se ve el aviso, el carrito queda igual y no se llama a `registerSale`

### Requirement: Conexión y sesión siempre a la vista
La pantalla SHALL mostrar siempre si está en línea (RN-OF-04). Sin red, o si la última sincronización falló, MUST decir "Sin conexión" y dejar seguir armando la venta. Si la sesión venció, MUST decir que la venta queda guardada y ofrecer ingresar. Si la persona perdió el acceso al local, MUST decirlo y dejar de aceptar lecturas. Los avisos MUST anunciarse a los lectores de pantalla y MUST NOT depender solo del color.

#### Scenario: Se corta internet
- **WHEN** hay 2 líneas, se corta la red y se escanea un producto que está en la caché
- **THEN** se ve "Sin conexión" y la línea se agrega igual

#### Scenario: Sesión vencida
- **WHEN** la caché pasa a `unauthenticated`
- **THEN** se avisa que la sesión venció, con un link para ingresar que vuelve a la pantalla de venta

### Requirement: Usable en el celular desde este change
La pantalla SHALL usar un solo árbol de componentes para todos los anchos, con un único `Scanner.Root`. Desde 360 px de ancho MUST poder armarse una venta sin teclado físico: cámara en modo continuo, búsqueda, ítem manual, `+`, `-`, quitar, cancelar y "Cobrar", con controles de al menos 44 px y sin desplazamiento horizontal. El total MUST verse sin desplazar con hasta 3 líneas cargadas y la cámara cerrada.

#### Scenario: Venta con el dedo
- **WHEN** en el proyecto `mobile` se agrega un producto con la cámara falsa, otro por nombre y un ítem manual
- **THEN** las 3 líneas y el total son correctos y no hay desplazamiento horizontal

