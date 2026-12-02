import { z } from "zod";

export const targetQuerySchema = z.object({
  kind: z.enum([
    "selection",
    "by_ids",
    "by_name",
    "by_type",
    "by_color",
    "by_spatial",
    "by_ordinal",
    "by_group",
    "all",
  ]),
  ids: z.array(z.string()).optional(),
  name: z.string().optional(),
  elementType: z.enum(["rectangle", "ellipse", "diamond", "arrow", "line", "text", "freedraw", "image", "connector", "shape"]).optional(),
  color: z.string().optional(),
  spatial: z.enum(["left", "right", "top", "bottom"]).optional(),
  ordinal: z.number().int().positive().optional(),
  groupId: z.string().optional(),
});

export type TargetQuery = z.infer<typeof targetQuerySchema>;

export const canvasCommandSchema = z.discriminatedUnion("type", [
  // History
  z.object({ type: z.literal("undo") }),
  z.object({ type: z.literal("redo") }),
  z.object({ type: z.literal("undo_last_ai") }),
  z.object({ type: z.literal("restore_previous") }),

  // Deletion & Erasing
  z.object({
    type: z.literal("delete_elements"),
    target: targetQuerySchema,
    reconnectEdges: z.boolean().optional(),
    confirmed: z.boolean().optional(),
  }),
  z.object({ type: z.literal("delete_connectors") }),
  z.object({ type: z.literal("delete_group"), target: targetQuerySchema, confirmed: z.boolean().optional() }),
  z.object({ type: z.literal("clear_canvas"), confirmed: z.boolean().optional() }),

  // Creation
  z.object({
    type: z.literal("create_shape"),
    shape: z.enum(["rectangle", "ellipse", "diamond"]),
    label: z.string().max(120).optional(),
    fill: z.string().optional(),
    stroke: z.string().optional(),
  }),
  z.object({
    type: z.literal("create_text"),
    text: z.string().min(1).max(300),
  }),
  z.object({
    type: z.literal("create_connector"),
    from: targetQuerySchema,
    to: targetQuerySchema,
    label: z.string().max(120).optional(),
  }),
  z.object({
    type: z.literal("duplicate_elements"),
    target: targetQuerySchema,
  }),
  z.object({
    type: z.literal("group_elements"),
    target: targetQuerySchema,
  }),
  z.object({
    type: z.literal("insert_node_between"),
    label: z.string().min(1).max(120),
    from: targetQuerySchema,
    to: targetQuerySchema,
    shape: z.enum(["rectangle", "ellipse", "diamond"]).optional(),
  }),

  // Transformation
  z.object({
    type: z.literal("move_elements"),
    target: targetQuerySchema,
    dx: z.number().finite(),
    dy: z.number().finite(),
  }),
  z.object({
    type: z.literal("resize_elements"),
    target: targetQuerySchema,
    width: z.number().finite().min(20).max(2000).optional(),
    height: z.number().finite().min(20).max(2000).optional(),
    matchUniform: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("rotate_elements"),
    target: targetQuerySchema,
    angleDeg: z.number().finite(),
  }),
  z.object({
    type: z.literal("style_elements"),
    target: targetQuerySchema,
    fill: z.string().optional(),
    stroke: z.string().optional(),
    fontFamily: z.number().int().optional(),
    opacity: z.number().min(10).max(100).optional(),
  }),
  z.object({
    type: z.literal("align_elements"),
    target: targetQuerySchema,
    axis: z.enum(["left", "center-h", "right", "top", "center-v", "bottom"]),
  }),
  z.object({
    type: z.literal("distribute_elements"),
    target: targetQuerySchema,
    axis: z.enum(["horizontal", "vertical"]),
  }),
  z.object({
    type: z.literal("rename_node"),
    target: targetQuerySchema,
    newLabel: z.string().min(1).max(160),
  }),

  // Diagram operations
  z.object({
    type: z.literal("reorganize_diagram"),
    direction: z.enum(["DOWN", "RIGHT"]).optional(),
  }),
  z.object({
    type: z.literal("change_layout_direction"),
    direction: z.enum(["DOWN", "RIGHT"]),
  }),
  z.object({
    type: z.literal("simplify_diagram"),
    target: targetQuerySchema.optional(),
  }),
  z.object({
    type: z.literal("expand_section"),
    target: targetQuerySchema.optional(),
    prompt: z.string().optional(),
  }),
  z.object({
    type: z.literal("add_missing_connections"),
  }),
  z.object({
    type: z.literal("remove_unnecessary_connections"),
  }),
]);

export type CanvasCommand = z.infer<typeof canvasCommandSchema>;
