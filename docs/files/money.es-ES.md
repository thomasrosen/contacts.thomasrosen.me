---
about: Qué se gastó, dónde y quién compró, leído de los tickets, y cómo cambian los precios con los años.
words: dinero, gastos, ticket, recibo, factura, compra, movimiento, artículo, precio, inflación, más caro, estadística
tools: set_booking, remove_booking, get_spending, get_prices
see: paper, facts, photos
---
# Dinero

La vista “Dinero” muestra qué gastaste y dónde, y cuánto cuestan las cosas. Cada movimiento pertenece a una foto o un archivo, casi siempre el ticket.

## Por sí sola

Cuando la app ha leído el texto de un ticket, busca en él importe, fecha, tienda, dirección, teléfono, correo, número fiscal y cada artículo. Esto ocurre solo en el dispositivo. Si varias fotos muestran [un documento](help:paper), es un solo movimiento. El movimiento se crea si se reconocen el importe y la fecha. Con artículos recibe también la categoría “Purchase”.

- **Dónde:** la tienda es una organización de la agenda. Si aún no está, la app la crea
- **Qué:** si un artículo se llama como una [cosa](help:facts), por ejemplo “Panecillos”, pertenece a ella
- Si eliges tú la cosa, vale también para los artículos impresos igual

## Organizaciones a partir de tickets

La dirección, el teléfono, el correo y el número fiscal están en la organización, no en el movimiento. Si ya existe, la app solo añade lo que falta. Otra dirección se añade como una sucursal más. En su página están sus gastos con todos los tickets.

Lo que se creó automáticamente lleva un signo violeta y el ticket como fuente. “Así es correcto” o cualquier cambio quita el signo. Si la organización no es esa, elige otra en el movimiento: la dirección se muda con ella. Si borras una, la app no vuelve a crearla.

## A mano

En los datos de una foto o un archivo, “Editar movimiento” o “Añadir movimiento”. Ahí está también quién compró. Sin ticket: el signo más en la vista “Dinero”. “No es un movimiento” lo quita, y la app no vuelve a leer ahí.

## Gastos y precios

“Gastos” muestra sumas por mes o año, por tienda y por persona. Al tocar una columna se ve solo ese tiempo. “Precios” muestra el precio más bajo, el medio y el más alto, por unidad o por ejemplo por kilo. En una cosa aparece también en su página, con cada compra. La [búsqueda](help:search) limita ambas.

## Lo que no se puede

- No hay cuentas, transferencias ni saldos
- Los nombres están como se imprimieron, también abreviados
- Si al leer falta algo, pone “… fuera de los artículos”
- Las distintas monedas no se convierten
