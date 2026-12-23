const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 4000 },
    calculations: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

messageSchema.index({ conversation: 1, user: 1, createdAt: 1 });

module.exports = mongoose.model('Message', messageSchema);
