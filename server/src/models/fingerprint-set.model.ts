import { model, models, Schema } from "mongoose";

const fingerprintSetSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    fingerprintIds: [{ type: Schema.Types.ObjectId, ref: "Fingerprint" }],
  },
  { timestamps: true },
);

export const FingerprintSet = models.FingerprintSet || model("FingerprintSet", fingerprintSetSchema);
