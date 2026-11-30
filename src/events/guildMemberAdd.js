import { userMention } from "discord.js";

const CHANNEL_NAME = process.env.CHANNEL_NAME;

const event = {
  name: "guildMemberAdd",
  async execute(member) {
    const channel = member.guild.channels.cache.find(
      (channel) => channel.name === CHANNEL_NAME
    );

    channel.send(getWelcomeMessage(member.id));
  },
};

const getWelcomeMessage = (userId) => {
  return {
    content: `Welcome ${userMention(userId)}! Start a game of Techdle with /techdle.`,
  };
};

export default event;
