maki.setup({
  provider = {
    default_model = "cpa/gpt-6.2-sol",
    allowed_models = {
      "cpa/gpt-6.2-sol",
      "cpa/gpt-6.3-astra",
      "llama-cpp/deepseek-v4.1-flash",
      "llama-cpp/qwen3.8-flash-next",
      "llama-cpp/qwen4-35b-a3b",
    },
    models = {
      ["cpa/gpt-6.2-sol"] = {
        thinking = "medium",
        context_window = 1050000,
      },
    },
  },
  plugins = {
    -- Pi's subagent roles all run the default model. Keep Maki subagents on
    -- the session model instead of resolving weak/medium/strong defaults.
    task = {
      allow_model_tier = false,
    },
  },
})
