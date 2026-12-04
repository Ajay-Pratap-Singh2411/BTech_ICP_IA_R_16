import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";

const fingerprintSetSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    fingerprintIds: [{ type: Schema.Types.ObjectId, ref: "Fingerprint" }],
  },
  { timestamps: true },
);

type FingerprintSetDocument = InferSchemaType<typeof fingerprintSetSchema>;
export const FingerprintSet =
  (models.FingerprintSet as Model<FingerprintSetDocument>) ||
  model<FingerprintSetDocument>("FingerprintSet", fingerprintSetSchema);
